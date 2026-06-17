// ─── Engine Team Staffing & Column Distribution (MURNI / pure) ───────────────
//
// Inti dari modul yang menggantikan workflow Excel (Mitarbeiterplanung). Modul
// ini TIDAK punya I/O: tidak ada Prisma, tidak ada fetch, tidak ada Date.now().
// Semua tanggal & data dilewatkan sebagai argumen → deterministik & mudah diuji
// (golden + property test, lihat scripts/test-staffing.ts).
//
// Pipeline 3 tahap (lihat kondisi.txt + Rencana_..._docx):
//   SPLIT   distributeColumns / rebalanceResidual  — bagi budget kolom ke tim
//   PLACE   placeBars                              — bar mundur dari Send (hari kerja)
//   RESOLVE resolveCollisions                      — clamp + spill + tambah anggota
//
// Konvensi: 1 kolom = 1 HARI KERJA (Sabtu-Minggu dilewati; libur belum, v1).
//
// KOREKSI PENTING (dari verifikasi): largest-remainder hanya menghasilkan SARAN
// AWAL. Angka 9/9/8/8/6/5 di kontoh kasus adalah distribusi TANGAN admin —
// tidak bisa keluar dari apportionment bobot rata (lihat scripts/test-staffing.ts:
// distributeColumns default justru memberi 12/9/6/6/6/6). Engine menjaga jumlah
// tetap eksak saat admin edit (rebalanceResidual) dan saat spill (invarian I1).

import { startOfDay } from "date-fns";
import {
  clampToWeekdayBack,
  subtractWorkdays,
  isWeekend,
} from "./workdays";

// ── Tipe ─────────────────────────────────────────────────────────────────────

export type StaffingRole = "KOOR_UTAMA" | "KOOR_PEMBANTU" | "SPECIALIST";

export type SpecialistType =
  | "ATAP" | "FENSTER" | "UMGEBUNG" | "TANGGA" | "STAHL" | "PIPA" | "LANTAI" | "GENERAL";

/** Bobot default per peran untuk SARAN awal SPLIT (koor porsi lebih besar). */
export const DEFAULT_ROLE_WEIGHTS: Record<StaffingRole, number> = {
  KOOR_UTAMA: 2.0,
  KOOR_PEMBANTU: 1.5,
  SPECIALIST: 1.0,
};

const ROLE_PRIORITY: Record<StaffingRole, number> = {
  KOOR_UTAMA: 0,
  KOOR_PEMBANTU: 1,
  SPECIALIST: 2,
};

export interface BusyInterval {
  /** Inklusif, granularitas hari. */
  start: Date;
  end: Date;
}

export interface StaffingMemberInput {
  id: string;
  employeeId: string;
  role: StaffingRole;
  specialistType?: SpecialistType;
  allocatedColumns?: number;
  isCoordinator?: boolean;
}

export interface Placement {
  memberId: string;
  employeeId: string;
  /** Kolom yang DIINGINKAN anggota ini. */
  allocatedColumns: number;
  /** Kolom yang benar-benar muat (setelah clamp tabrakan). */
  placedColumns: number;
  start: Date | null;
  end: Date | null;
  isCoordinator: boolean;
  /** Tanggal tanda "x" koordinator (= Send, bila isCoordinator). */
  coordinatorMarkDate: Date | null;
}

// ── SPLIT: largest-remainder (Hamilton) apportionment ─────────────────────────

interface WeightedMember {
  id: string;
  role: StaffingRole;
  weight?: number;
}

function weightOf(m: WeightedMember, weights: Record<StaffingRole, number>): number {
  return m.weight ?? weights[m.role] ?? 1;
}

/**
 * Bagi `budget` kolom ke anggota memakai largest-remainder berbasis bobot peran.
 * Hasil dijamin BERJUMLAH PERSIS `budget` (bila ada anggota & budget >= 0).
 * Ini SARAN AWAL — admin boleh meng-edit, lalu pakai rebalanceResidual.
 */
export function distributeColumns(
  budget: number,
  members: WeightedMember[],
  opts?: { roleWeights?: Record<StaffingRole, number> },
): { id: string; columns: number }[] {
  const weights = opts?.roleWeights ?? DEFAULT_ROLE_WEIGHTS;
  const b = Math.max(0, Math.floor(budget));
  if (members.length === 0) return [];
  if (b === 0) return members.map((m) => ({ id: m.id, columns: 0 }));

  const totalWeight = members.reduce((s, m) => s + weightOf(m, weights), 0);
  if (totalWeight <= 0) {
    // Tanpa bobot bermakna → bagi rata via largest-remainder bobot 1.
    return distributeColumns(b, members.map((m) => ({ ...m, weight: 1 })), opts);
  }

  const rows = members.map((m) => {
    const ideal = (b * weightOf(m, weights)) / totalWeight;
    const floor = Math.floor(ideal);
    return { id: m.id, role: m.role, columns: floor, frac: ideal - floor };
  });

  let remainder = b - rows.reduce((s, r) => s + r.columns, 0);
  const order = [...rows].sort(
    (x, y) =>
      y.frac - x.frac ||
      ROLE_PRIORITY[x.role] - ROLE_PRIORITY[y.role] ||
      (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
  );
  for (let i = 0; i < order.length && remainder > 0; i++, remainder--) {
    order[i].columns += 1;
  }
  return rows.map((r) => ({ id: r.id, columns: r.columns }));
}

interface ResidualMember extends WeightedMember {
  locked?: boolean;
  columns?: number;
}

/**
 * Setelah admin mengunci sebagian angka, sebar SISA (budget - jumlah terkunci)
 * ke anggota yang belum terkunci via largest-remainder. Menjaga jumlah eksak.
 * Bila sisa <= 0, anggota tak-terkunci diberi 0 (angka terkunci tidak dipotong;
 * over-budget yang disengaja admin tampil sebagai delta +n).
 */
export function rebalanceResidual(
  budget: number,
  members: ResidualMember[],
  opts?: { roleWeights?: Record<StaffingRole, number> },
): { id: string; columns: number }[] {
  const lockedSum = members
    .filter((m) => m.locked)
    .reduce((s, m) => s + Math.max(0, m.columns ?? 0), 0);
  const unlocked = members.filter((m) => !m.locked);
  const residual = Math.max(0, Math.floor(budget) - lockedSum);

  const dist = new Map(
    distributeColumns(residual, unlocked, opts).map((d) => [d.id, d.columns]),
  );
  return members.map((m) =>
    m.locked
      ? { id: m.id, columns: Math.max(0, m.columns ?? 0) }
      : { id: m.id, columns: dist.get(m.id) ?? 0 },
  );
}

/** delta = jumlah kolom yang DIRENCANAKAN admin - budget. (+n over / -n under). */
export function computeDelta(
  members: { allocatedColumns?: number }[],
  budget: number,
): number {
  const planned = members.reduce((s, m) => s + Math.max(0, m.allocatedColumns ?? 0), 0);
  return planned - Math.floor(budget);
}

// ── Util tanggal / occupancy ──────────────────────────────────────────────────

function dayTs(d: Date): number {
  return startOfDay(d).getTime();
}

function dayInInterval(day: Date, iv: BusyInterval): boolean {
  const d = dayTs(day);
  return d >= dayTs(iv.start) && d <= dayTs(iv.end);
}

function dayBusy(day: Date, busy: BusyInterval[]): boolean {
  return busy.some((iv) => dayInInterval(day, iv));
}

/** Hari-hari KERJA mundur dari `anchorEnd`, maksimum `count`, berhenti bila
 *  melewati `spanStart`. Dikembalikan menaik (awal → akhir). */
function workingDaysBackFrom(anchorEnd: Date, count: number, spanStart: Date): Date[] {
  const days: Date[] = [];
  let cur = clampToWeekdayBack(anchorEnd);
  const floor = startOfDay(spanStart).getTime();
  // Guard keras supaya tak pernah infinite walau spanStart aneh.
  let guard = 0;
  while (days.length < count && guard < 100000) {
    if (dayTs(cur) < floor) break;
    if (!isWeekend(cur)) days.push(cur);
    cur = subtractWorkdays(cur, 1);
    guard++;
  }
  days.reverse();
  return days;
}

interface RunResult {
  placed: number;
  start: Date | null;
  end: Date | null;
}

/** Tempatkan `columns` hari kerja mundur dari Send, di-CLAMP ke run BEBAS
 *  terpanjang (vs occupancy `busy`). placed bisa < columns (tabrakan / deadline). */
function placeMember(
  columns: number,
  anchorEnd: Date,
  spanStart: Date,
  busy: BusyInterval[],
): RunResult {
  if (columns <= 0) return { placed: 0, start: null, end: null };
  const days = workingDaysBackFrom(anchorEnd, columns, spanStart);
  let bestStart = -1, bestLen = 0;
  let curStart = -1, curLen = 0;
  for (let i = 0; i < days.length; i++) {
    if (!dayBusy(days[i], busy)) {
      if (curLen === 0) curStart = i;
      curLen++;
      if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
    } else {
      curLen = 0;
    }
  }
  if (bestLen === 0) return { placed: 0, start: null, end: null };
  return { placed: bestLen, start: days[bestStart], end: days[bestStart + bestLen - 1] };
}

/** Run bebas terpanjang yang bisa ditempati employee ini dalam [spanStart, Send]. */
function maxPlaceable(anchorEnd: Date, spanStart: Date, busy: BusyInterval[]): number {
  return placeMember(100000, anchorEnd, spanStart, busy).placed;
}

// ── PLACE: penempatan naif (tanpa clamp) untuk Stage 2 ────────────────────────

/**
 * Tempatkan tiap anggota: end = Send (clamp ke weekday), start = (cols-1) hari
 * kerja sebelum end. TIDAK memeriksa tabrakan (itu tugas resolveCollisions);
 * berguna untuk preview "happy path".
 */
export function placeBars(anchorDate: Date, members: StaffingMemberInput[]): Placement[] {
  const end = clampToWeekdayBack(anchorDate);
  return members.map((m) => {
    const cols = Math.max(0, m.allocatedColumns ?? 0);
    if (cols <= 0) {
      return {
        memberId: m.id, employeeId: m.employeeId, allocatedColumns: 0, placedColumns: 0,
        start: null, end: null, isCoordinator: !!m.isCoordinator, coordinatorMarkDate: null,
      };
    }
    const start = subtractWorkdays(end, cols - 1);
    return {
      memberId: m.id, employeeId: m.employeeId, allocatedColumns: cols, placedColumns: cols,
      start, end,
      isCoordinator: !!m.isCoordinator,
      coordinatorMarkDate: m.isCoordinator ? end : null,
    };
  });
}

/**
 * Tempatkan tim memakai angka allocatedColumns yang ADA, di-CLAMP ke run bebas
 * (vs occupancy) — TANPA spill / tambah anggota. Dipakai jalur "Apply": menaruh
 * angka yang sudah difinalkan admin tanpa diam-diam memindah kolom. Bila
 * placedColumns < allocatedColumns → masih ada tabrakan yang perlu disurfacing.
 */
export function placeTeam(
  anchorDate: Date,
  spanStart: Date,
  members: StaffingMemberInput[],
  busyByEmployee: Record<string, BusyInterval[]>,
): Placement[] {
  const anchorEnd = clampToWeekdayBack(anchorDate);
  return members.map((m) => {
    const cols = Math.max(0, m.allocatedColumns ?? 0);
    const r = placeMember(cols, anchorEnd, spanStart, busyByEmployee[m.employeeId] ?? []);
    return {
      memberId: m.id,
      employeeId: m.employeeId,
      allocatedColumns: cols,
      placedColumns: r.placed,
      start: r.start,
      end: r.end,
      isCoordinator: !!m.isCoordinator,
      coordinatorMarkDate: m.isCoordinator && r.end ? anchorEnd : null,
    };
  });
}

/** Tabrakan per anggota: interval busy employee yang menindih [start,end] bar. */
export function detectMemberCollisions(
  placements: Placement[],
  busyByEmployee: Record<string, BusyInterval[]>,
): { memberId: string; overlaps: BusyInterval[] }[] {
  const out: { memberId: string; overlaps: BusyInterval[] }[] = [];
  for (const p of placements) {
    if (!p.start || !p.end) continue;
    const busy = busyByEmployee[p.employeeId] ?? [];
    const overlaps = busy.filter(
      (iv) => dayTs(iv.start) <= dayTs(p.end as Date) && dayTs(iv.end) >= dayTs(p.start as Date),
    );
    if (overlaps.length) out.push({ memberId: p.memberId, overlaps });
  }
  return out;
}

// ── RESOLVE: clamp + spill (first-fit) + tambah anggota + UNRESOLVED ──────────

export interface ResolveInput {
  budget: number;
  anchorDate: Date;
  /** Hari kerja paling awal yang boleh dipakai (mis. datenToAsia / To Bali). */
  spanStart: Date;
  members: StaffingMemberInput[];
  /** Assignment lain + cuti (LeaveRecord) per employeeId, sebagai occupancy. */
  busyByEmployee: Record<string, BusyInterval[]>;
  /** Kandidat untuk anggota baru (tipe specialist), kalau spill tak cukup. */
  candidatePool?: { employeeId: string; specialistType: SpecialistType }[];
}

export interface ResolveResult {
  placements: Placement[];
  finalMembers: (StaffingMemberInput & { allocatedColumns: number })[];
  spills: { fromMemberId: string; toMemberId: string; columns: number }[];
  addedMembers: { employeeId: string; specialistType: SpecialistType; columns: number }[];
  /** Kolom yang TIDAK bisa ditempatkan di mana pun (tak pernah dibuang diam2). */
  unresolvedColumns: number;
  /** delta = direncanakan - budget (dari angka admin; konservatif terhadap spill). */
  delta: number;
  warnings: string[];
}

function compatible(a: SpecialistType | undefined, b: SpecialistType | undefined): boolean {
  if (!a || !b) return true;
  return a === b || a === "GENERAL" || b === "GENERAL";
}

function pickCandidate(
  pool: { employeeId: string; specialistType: SpecialistType }[],
  type: SpecialistType | undefined,
  used: Set<string>,
): { employeeId: string; specialistType: SpecialistType } | null {
  const avail = pool.filter((c) => !used.has(c.employeeId));
  const byId = (x: { employeeId: string }, y: { employeeId: string }) =>
    x.employeeId < y.employeeId ? -1 : x.employeeId > y.employeeId ? 1 : 0;
  const exact = avail.filter((c) => type && c.specialistType === type).sort(byId);
  if (exact.length) return exact[0];
  const general = avail.filter((c) => c.specialistType === "GENERAL").sort(byId);
  if (general.length) return general[0];
  const compat = avail.filter((c) => compatible(c.specialistType, type)).sort(byId);
  return compat.length ? compat[0] : null;
}

/**
 * Tahap RESOLVE penuh. Menempatkan tiap anggota (clamp ke run bebas), lalu
 * mengalihkan overflow: first-fit ke rekan kompatibel paling longgar, kalau
 * tak cukup → usul anggota baru dari pool, sisanya → UNRESOLVED (tak dibuang).
 *
 * INVARIAN I1: sum(final allocated) + unresolvedColumns == sum(initial allocated).
 */
export function resolveCollisions(input: ResolveInput): ResolveResult {
  const { anchorDate, spanStart, members, busyByEmployee, candidatePool = [], budget } = input;
  const anchorEnd = clampToWeekdayBack(anchorDate);
  const busyOf = (empId: string) => busyByEmployee[empId] ?? [];
  const warnings: string[] = [];

  if (dayTs(anchorEnd) < dayTs(spanStart)) {
    warnings.push("Infeasible: tanggal Send jatuh sebelum spanStart (deadline tidak mungkin).");
  }

  const alloc = new Map<string, number>();
  const empOf = new Map<string, string>();
  const typeOf = new Map<string, SpecialistType | undefined>();
  for (const m of members) {
    alloc.set(m.id, Math.max(0, m.allocatedColumns ?? 0));
    empOf.set(m.id, m.employeeId);
    typeOf.set(m.id, m.specialistType);
  }
  const initialTotal = [...alloc.values()].reduce((s, v) => s + v, 0);

  // 1) Tempatkan tiap anggota (clamp). Kumpulkan overflow + kecilkan alloc.
  interface Over { memberId: string; specialistType?: SpecialistType; columns: number }
  const overflows: Over[] = [];
  for (const m of members) {
    const cols = alloc.get(m.id) as number;
    const r = placeMember(cols, anchorEnd, spanStart, busyOf(m.employeeId));
    if (r.placed < cols) {
      overflows.push({ memberId: m.id, specialistType: m.specialistType, columns: cols - r.placed });
      alloc.set(m.id, r.placed);
    }
  }

  const spills: { fromMemberId: string; toMemberId: string; columns: number }[] = [];
  const addedMembers: { employeeId: string; specialistType: SpecialistType; columns: number }[] = [];
  const usedPoolEmp = new Set<string>();
  let unresolvedColumns = 0;

  // Proses overflow terbesar dulu (FFD), tie-break memberId.
  overflows.sort((a, b) => b.columns - a.columns || (a.memberId < b.memberId ? -1 : 1));

  for (const ov of overflows) {
    let remaining = ov.columns;
    let guard = 0;
    while (remaining > 0 && guard < 1000) {
      guard++;
      // (a) Alihkan ke rekan tim mana pun yang masih punya kapasitas (sesuai
      //     manual workflow: "ke anggota tim lain yg masih kosong" — lintas
      //     spesialisasi diperbolehkan). Rank paling longgar dulu (least-loaded);
      //     tipe specialist sama hanya jadi tiebreak halus.
      const absorbers = members
        .filter((a) => a.id !== ov.memberId)
        .map((a) => {
          const cur = alloc.get(a.id) as number;
          const spare = Math.max(0, maxPlaceable(anchorEnd, spanStart, busyOf(a.employeeId)) - cur);
          const sameType =
            a.specialistType && ov.specialistType && a.specialistType === ov.specialistType ? 0 : 1;
          return { id: a.id, cur, spare, sameType };
        })
        .filter((x) => x.spare > 0)
        .sort((x, y) => y.spare - x.spare || x.sameType - y.sameType || (x.id < y.id ? -1 : 1));

      if (absorbers.length) {
        const top = absorbers[0];
        const take = Math.min(remaining, top.spare);
        alloc.set(top.id, top.cur + take);
        spills.push({ fromMemberId: ov.memberId, toMemberId: top.id, columns: take });
        remaining -= take;
        continue;
      }

      // (b) Tak ada rekan → usul anggota baru dari pool.
      const cand = pickCandidate(candidatePool, ov.specialistType, usedPoolEmp);
      if (cand) {
        const cap = maxPlaceable(anchorEnd, spanStart, busyOf(cand.employeeId));
        const take = Math.min(remaining, cap);
        if (take > 0) {
          usedPoolEmp.add(cand.employeeId);
          // Catat tipe KANDIDAT yang sebenarnya (skill yang dia bawa), bukan
          // tipe pekerjaan yang overflow — cocok dgn kondisi.txt ("anggota general").
          addedMembers.push({
            employeeId: cand.employeeId,
            specialistType: cand.specialistType,
            columns: take,
          });
          remaining -= take;
          continue;
        }
      }
      break; // tak ada yang bisa menyerap
    }
    unresolvedColumns += remaining;
  }

  // 2) Susun finalMembers + placements.
  const finalMembers: (StaffingMemberInput & { allocatedColumns: number })[] = members.map((m) => ({
    ...m,
    allocatedColumns: alloc.get(m.id) as number,
  }));
  let addedIdx = 0;
  for (const am of addedMembers) {
    finalMembers.push({
      id: `added-${addedIdx++}-${am.employeeId}`,
      employeeId: am.employeeId,
      role: "SPECIALIST",
      specialistType: am.specialistType,
      allocatedColumns: am.columns,
      isCoordinator: false,
    });
  }

  const placements: Placement[] = finalMembers.map((m) => {
    const r = placeMember(m.allocatedColumns, anchorEnd, spanStart, busyOf(m.employeeId));
    return {
      memberId: m.id,
      employeeId: m.employeeId,
      allocatedColumns: m.allocatedColumns,
      placedColumns: r.placed,
      start: r.start,
      end: r.end,
      isCoordinator: !!m.isCoordinator,
      coordinatorMarkDate: m.isCoordinator && r.end ? clampToWeekdayBack(anchorDate) : null,
    };
  });

  if (unresolvedColumns > 0) {
    warnings.push(`${unresolvedColumns} kolom tidak bisa ditempatkan (UNRESOLVED) — tambah kapasitas atau terima under-fill.`);
  }

  // Sanity I1 (defensif; seharusnya selalu benar).
  const finalTotal = finalMembers.reduce((s, m) => s + m.allocatedColumns, 0);
  if (finalTotal + unresolvedColumns !== initialTotal) {
    warnings.push(`PERINGATAN INTERNAL: invarian jumlah kolom pecah (${finalTotal}+${unresolvedColumns} != ${initialTotal}).`);
  }

  return {
    placements,
    finalMembers,
    spills,
    addedMembers,
    unresolvedColumns,
    delta: computeDelta(members, budget),
    warnings,
  };
}
