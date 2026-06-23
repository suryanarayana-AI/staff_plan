// ─── Jembatan Prisma ↔ engine staffing murni ─────────────────────────────────
//
// Memuat data dari DB, memanggil engine murni (src/lib/staffing.ts), dan menulis
// hasilnya kembali sebagai Assignment. Engine tetap bebas-I/O; semua sentuhan DB
// ada di sini. Jalur "apply" dibungkus prisma.$transaction (atomik).

import type { Prisma, PrismaClient } from "@prisma/client";
import {
  resolveCollisions,
  placeTeam,
  computeDelta,
  freeRunwayFromAnchor,
  memberAnchorEnd,
  type StaffingMemberInput,
  type BusyInterval,
  type SpecialistType,
  type StaffingRole,
} from "./staffing";
import { subtractWorkdays, clampToWeekdayBack } from "./workdays";
import { ensurePlanningProjectForAuftrag } from "./auftragPlanningProjects";
import { SKILLNAME_TO_SPECIALIST } from "./specialistSkillMap";

type Db = PrismaClient | Prisma.TransactionClient;

const FULL_DAY_START = 480; // 08:00
const FULL_DAY_END = 1020; // 17:00

const SPECIALIST_TYPES: SpecialistType[] = [
  "ATAP", "FENSTER", "UMGEBUNG", "TANGGA", "STAHL", "PIPA", "LANTAI", "GENERAL",
];

function roleOf(s: string): StaffingRole {
  return s === "KOOR_UTAMA" || s === "KOOR_PEMBANTU" ? s : "SPECIALIST";
}
function specialistTypeOf(s: string): SpecialistType | undefined {
  return SPECIALIST_TYPES.includes(s as SpecialistType) ? (s as SpecialistType) : undefined;
}

/** v1: cuti FULL-day (menutup 08:00–17:00) memblokir kolom; cuti sebagian tidak.
 *  PENDING & APPROVED dihitung; REJECTED tidak (konsisten computeLeaveUsage). */
function leaveBlocksWorkday(l: { startMinute: number; endMinute: number; status: string }): boolean {
  if (l.status === "REJECTED") return false;
  return l.startMinute <= FULL_DAY_START && l.endMinute >= FULL_DAY_END;
}

/** Occupancy per employee = Assignment lain + cuti full-day (non-rejected).
 *  excludeStaffingMemberIds: jangan hitung bar yang DIHASILKAN staffing ini
 *  sendiri (supaya propose/re-apply tidak menabrak dirinya sendiri). */
export async function buildBusyByEmployee(
  db: Db,
  employeeIds: string[],
  opts?: { excludeStaffingMemberIds?: string[] },
): Promise<Record<string, BusyInterval[]>> {
  const out: Record<string, BusyInterval[]> = {};
  if (employeeIds.length === 0) return out;
  for (const id of employeeIds) out[id] = [];

  const exclude = opts?.excludeStaffingMemberIds ?? [];
  const assignments = await db.assignment.findMany({
    where: {
      employeeId: { in: employeeIds },
      ...(exclude.length
        ? { OR: [{ staffingMemberId: null }, { staffingMemberId: { notIn: exclude } }] }
        : {}),
    },
    select: { employeeId: true, startDate: true, endDate: true },
  });
  for (const a of assignments) out[a.employeeId]?.push({ start: a.startDate, end: a.endDate });

  const leaves = await db.leaveRecord.findMany({
    where: { employeeId: { in: employeeIds }, status: { not: "REJECTED" } },
    select: { employeeId: true, date: true, startMinute: true, endMinute: true, status: true },
  });
  for (const l of leaves) {
    if (leaveBlocksWorkday(l)) out[l.employeeId]?.push({ start: l.date, end: l.date });
  }
  return out;
}

/** Kandidat untuk branch "tambah anggota baru" engine + saran skill di UI.
 *  Employee ACTIVE yang belum jadi member, ditandai SpecialistType dari skill
 *  tertinggi yang ia punya (fallback GENERAL). */
export async function buildCandidatePool(
  db: Db,
  excludeEmployeeIds: string[],
): Promise<{ employeeId: string; specialistType: SpecialistType }[]> {
  const emps = await db.employee.findMany({
    where: { status: "ACTIVE", id: { notIn: excludeEmployeeIds } },
    include: { skills: { include: { skill: true } } },
  });
  return emps.map((e) => {
    let bestType: SpecialistType = "GENERAL";
    let bestRating = -1;
    for (const es of e.skills) {
      const t = SKILLNAME_TO_SPECIALIST[es.skill.name] as SpecialistType | undefined;
      if (t && es.rating > bestRating) {
        bestRating = es.rating;
        bestType = t;
      }
    }
    return { employeeId: e.id, specialistType: bestType };
  });
}

export interface LoadedStaffing {
  id: string;
  auftragId: string;
  status: string;
  budget: number;
  anchorDate: Date | null;
  spanStart: Date;
  members: StaffingMemberInput[];
}

/** Muat staffing + auftrag + member, susun input untuk engine. */
export async function loadStaffing(db: Db, staffingId: string): Promise<LoadedStaffing | null> {
  const s = await db.projectStaffing.findUnique({
    where: { id: staffingId },
    include: { members: { orderBy: { order: "asc" } }, auftrag: true },
  });
  if (!s) return null;

  const anchorDate = s.auftrag.datenFromAsia ?? s.auftrag.datenabgabe ?? null;
  const spanStart =
    s.auftrag.datenToAsia ?? (anchorDate ? subtractWorkdays(anchorDate, 200) : new Date(0));

  const members: StaffingMemberInput[] = s.members.map((m) => ({
    id: m.id,
    employeeId: m.employeeId,
    role: roleOf(m.roleName),
    specialistType: specialistTypeOf(m.specialistType),
    allocatedColumns: m.allocatedColumns,
    isCoordinator: m.isCoordinator,
  }));

  return {
    id: s.id,
    auftragId: s.auftragId,
    status: s.status,
    budget: s.collumBudget,
    anchorDate,
    spanStart,
    members,
  };
}

export interface StaffingProposal {
  delta: number;
  unresolvedColumns: number;
  spills: { fromMemberId: string; toMemberId: string; columns: number }[];
  addedMembers: { employeeId: string; specialistType: SpecialistType; columns: number }[];
  /** Pool kandidat (employee aktif non-member) + tipe spesialis terderivasi dari skill. */
  candidates: { employeeId: string; specialistType: SpecialistType }[];
  /** Sumbu waktu bersama untuk mini-timeline per baris (null bila anchor kosong). */
  window: { start: string; end: string } | null;
  placements: {
    memberId: string;
    employeeId: string;
    allocatedColumns: number;
    placedColumns: number;
    start: string | null;
    end: string | null;
    isCoordinator: boolean;
    coordinatorMarkDate: string | null;
    /** Ruang kosong (hari kerja bebas dari anchor sampai project lama). */
    freeColumns: number;
    /** Occupancy (project lama) dipotong ke window, untuk strip abu-abu. */
    busy: { start: string; end: string }[];
  }[];
  warnings: string[];
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Jalankan engine penuh (clamp + spill + add-member + UNRESOLVED) untuk ditampilkan
 *  ke admin sebagai usulan. Tidak menulis apa pun. */
export async function proposeStaffing(
  db: Db,
  staffingId: string,
  opts?: { candidatePool?: { employeeId: string; specialistType: SpecialistType }[] },
): Promise<StaffingProposal | null> {
  const loaded = await loadStaffing(db, staffingId);
  if (!loaded) return null;
  const memberEmpIds = loaded.members.map((m) => m.employeeId);
  // Pool kandidat (skill-aware) supaya engine bisa mengusulkan "tambah anggota".
  const candidatePool = opts?.candidatePool ?? (await buildCandidatePool(db, memberEmpIds));
  if (!loaded.anchorDate) {
    return {
      delta: 0, unresolvedColumns: 0, spills: [], addedMembers: [], candidates: candidatePool, window: null, placements: [],
      warnings: ["Tanggal Send (datenFromAsia) & To Customer kosong — set tanggal dulu."],
    };
  }
  const busy = await buildBusyByEmployee(
    db,
    memberEmpIds,
    { excludeStaffingMemberIds: loaded.members.map((m) => m.id) },
  );
  const anchor = loaded.anchorDate as Date;
  const res = resolveCollisions({
    budget: loaded.budget,
    anchorDate: anchor,
    spanStart: loaded.spanStart,
    members: loaded.members,
    busyByEmployee: busy,
    candidatePool,
  });

  // Sumbu waktu bersama untuk mini-timeline: [windowStart .. Send].
  const sendEnd = clampToWeekdayBack(anchor);
  const wsCandidate = subtractWorkdays(sendEnd, loaded.budget + 5);
  const windowStart = wsCandidate.getTime() < loaded.spanStart.getTime() ? loaded.spanStart : wsCandidate;
  const wsMs = windowStart.getTime();
  const weMs = sendEnd.getTime();
  const coordById = new Map(loaded.members.map((m) => [m.id, !!m.isCoordinator]));
  const clipBusy = (emp: string) =>
    (busy[emp] ?? [])
      .map((iv) => ({ s: Math.max(iv.start.getTime(), wsMs), e: Math.min(iv.end.getTime(), weMs) }))
      .filter((x) => x.e >= x.s)
      .map((x) => ({ start: new Date(x.s).toISOString(), end: new Date(x.e).toISOString() }));
  const freeColsOf = (memberId: string, emp: string) =>
    freeRunwayFromAnchor(memberAnchorEnd(anchor, coordById.get(memberId) ?? false), loaded.spanStart, busy[emp] ?? []);

  return {
    delta: res.delta,
    unresolvedColumns: res.unresolvedColumns,
    spills: res.spills,
    addedMembers: res.addedMembers,
    candidates: candidatePool,
    window: { start: windowStart.toISOString(), end: sendEnd.toISOString() },
    placements: res.placements.map((p) => ({
      memberId: p.memberId,
      employeeId: p.employeeId,
      allocatedColumns: p.allocatedColumns,
      placedColumns: p.placedColumns,
      start: iso(p.start),
      end: iso(p.end),
      isCoordinator: p.isCoordinator,
      coordinatorMarkDate: iso(p.coordinatorMarkDate),
      freeColumns: freeColsOf(p.memberId, p.employeeId),
      busy: clipBusy(p.employeeId),
    })),
    warnings: res.warnings,
  };
}

export interface ApplyResult {
  ok: boolean;
  written: number;
  unresolvedColumns: number;
  status: string;
  warnings: string[];
}

/** Tulis komposisi tim SAAT INI ke Gantt sebagai Assignment (clamp anti-overlap,
 *  TANPA spill otomatis — admin menyelesaikan tabrakan di panel lebih dulu).
 *  Atomik via $transaction; bar lama hasil apply staffing ini dihapus dulu. */
export async function applyStaffing(
  prisma: PrismaClient,
  staffingId: string,
  opts?: { createdById?: string },
): Promise<ApplyResult> {
  const loaded = await loadStaffing(prisma, staffingId);
  if (!loaded) {
    return { ok: false, written: 0, unresolvedColumns: 0, status: "DRAFT", warnings: ["Staffing tidak ditemukan."] };
  }
  if (!loaded.anchorDate) {
    return { ok: false, written: 0, unresolvedColumns: 0, status: loaded.status, warnings: ["Tanggal Send & To Customer kosong."] };
  }

  const auftrag = await prisma.auftrag.findUnique({ where: { id: loaded.auftragId } });
  if (!auftrag) {
    return { ok: false, written: 0, unresolvedColumns: 0, status: loaded.status, warnings: ["Auftrag tidak ditemukan."] };
  }
  // Jembatan Auftrag → Planning Project (reuse helper yang sudah ada).
  const project = await ensurePlanningProjectForAuftrag(prisma, auftrag);
  const projectId = auftrag.linkedProjectId ?? project?.id ?? null;
  if (!projectId) {
    return {
      ok: false, written: 0, unresolvedColumns: 0, status: loaded.status,
      warnings: ["Tidak bisa membuat Planning Project (status auftrag harus READY/ON_PROCESS)."],
    };
  }

  const memberIds = loaded.members.map((m) => m.id);
  const busy = await buildBusyByEmployee(
    prisma,
    loaded.members.map((m) => m.employeeId),
    { excludeStaffingMemberIds: memberIds },
  );
  const placements = placeTeam(loaded.anchorDate, loaded.spanStart, loaded.members, busy);

  let unresolved = 0;
  for (const p of placements) unresolved += Math.max(0, p.allocatedColumns - p.placedColumns);
  const toWrite = placements.filter((p) => p.start && p.end && p.placedColumns > 0);
  const label = auftrag.projektNo || auftrag.auftragNr;
  
  // Encode marker ke notes supaya Gantt bisa menggambar tanda ✕ (koor kumpul @
  // Send) + notasi Δ (planned-budget) tanpa mengubah pipeline Gantt:
  //   "[Staffing] <label>"                — anggota biasa
  //   "[Staffing|KOOR] <label>"           — koordinator
  //   "[Staffing|KOOR|Δ+2] <label>"       — koordinator + delta proyek
  const delta = computeDelta(loaded.members, loaded.budget);
  const coordById = new Map(loaded.members.map((m) => [m.id, !!m.isCoordinator]));
  const staffingNote = (memberId: string): string => {
    if (!coordById.get(memberId)) return `[Staffing] ${label}`;
    const dTok = delta !== 0 ? `|Δ${delta > 0 ? "+" : ""}${delta}` : "";
    return `[Staffing|KOOR${dTok}] ${label}`;
  };

  await prisma.$transaction(async (tx) => {
    await tx.assignment.deleteMany({ where: { staffingMemberId: { in: memberIds } } });
    for (const p of toWrite) {
      await tx.assignment.create({
        data: {
          employeeId: p.employeeId,
          projectId,
          type: "PROJECT",
          startDate: p.start as Date,
          endDate: p.end as Date,
          notes: staffingNote(p.memberId),
          staffingMemberId: p.memberId,
          createdById: opts?.createdById ?? null,
        },
      });
    }
    await tx.projectStaffing.update({ where: { id: staffingId }, data: { status: "APPLIED" } });
  });

  const warnings: string[] = [];
  if (unresolved > 0) {
    warnings.push(`${unresolved} kolom tidak tertempatkan (tabrakan tersisa) — selesaikan di panel staffing lalu apply ulang.`);
  }
  return { ok: true, written: toWrite.length, unresolvedColumns: unresolved, status: "APPLIED", warnings };
}
