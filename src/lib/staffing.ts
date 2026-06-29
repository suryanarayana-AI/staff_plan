// ─── Engine Team Staffing & Column Distribution (MURNI / pure) ───────────────
//
// Inti dari modul yang menggantikan workflow Excel (Mitarbeiterplanung). Modul
// ini TIDAK punya I/O: tidak ada Prisma, tidak ada fetch, tidak ada Date.now().
// Semua tanggal & data dilewatkan sebagai argumen → deterministik & mudah diuji
// (golden + property test, lihat scripts/test-staffing.ts).
//
// Pipeline 3 tahap (lihat kondisi.txt + Rencana_..._docx):
//   SPLIT   distributeColumns   — bagi budget kolom ke tim (water-filling sadar
//                                 kapasitas + bobot; cap ke free runway tiap orang)
//   PLACE   placeBars           — bar mundur dari Send (hari kerja)
//   RESOLVE resolveCollisions   — clamp + spill + tambah anggota
//
// Konvensi: 1 kolom = 1 HARI KERJA. Sabtu-Minggu SELALU dilewati; HARI LIBUR
// opsional dilewati bila `holidays` (Set timestamp startOfDay) diteruskan oleh
// pemanggil (service memuatnya dari tabel Holiday). Tanpa `holidays` → perilaku
// lama (weekend-only), jadi backward-compatible.
//
// distributeColumns sengaja SADAR-KAPASITAS: orang yang sibuk (free runway kecil)
// otomatis dapat lebih sedikit kolom → titik-awal pembagian minim tabrakan, bukan
// baru ketahuan saat RESOLVE. Bobot opsional dipakai mode "spec-driven" (jam dari
// ProjectSpec). Engine menjaga jumlah tetap eksak saat spill (invarian I1).

import { startOfDay, addDays } from "date-fns";
import { isWeekend } from "./workdays";

// ── Tipe ─────────────────────────────────────────────────────────────────────

export type StaffingRole = "KOOR_UTAMA" | "KOOR_PEMBANTU" | "SPECIALIST";

export type SpecialistType =
  | "ATAP" | "FENSTER" | "UMGEBUNG" | "TANGGA" | "STAHL" | "PIPA" | "LANTAI" | "GENERAL";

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

// ── Hari kerja sadar-libur ────────────────────────────────────────────────────
// Set kosong default → hasil identik dengan logika weekend-only lama (clampToWeekdayBack
// / subtractWorkdays), jadi pemanggil & tes lama tidak berubah perilakunya.

/** Set hari libur (timestamp startOfDay). Default tak ada libur. */
export type Holidays = ReadonlySet<number>;
const NO_HOLIDAYS: Holidays = new Set();

function isNonWorking(d: Date, holidays: Holidays): boolean {
  return isWeekend(d) || holidays.has(dayTs(d));
}

/** Geser MUNDUR ke hari kerja terdekat (≤ d). Libur & weekend dilompati. */
function clampBackToWorking(d: Date, holidays: Holidays): Date {
  let x = startOfDay(d);
  let guard = 0;
  while (isNonWorking(x, holidays) && guard++ < 100000) x = addDays(x, -1);
  return x;
}

/** Hari kerja TEPAT sebelum d (d sendiri dilewati). */
function prevWorking(d: Date, holidays: Holidays): Date {
  let x = addDays(startOfDay(d), -1);
  let guard = 0;
  while (isNonWorking(x, holidays) && guard++ < 100000) x = addDays(x, -1);
  return x;
}

/** Mundur `n` hari kerja dari `end` (n dijepit ≥ 0). */
function subtractWorkingDays(end: Date, n: number, holidays: Holidays): Date {
  let x = startOfDay(end);
  for (let i = 0; i < Math.max(0, n); i++) x = prevWorking(x, holidays);
  return x;
}

/** Hari-hari KERJA mundur dari `anchorEnd`, maksimum `count`, berhenti bila
 *  melewati `spanStart`. Dikembalikan menaik (awal → akhir). */
function workingDaysBackFrom(anchorEnd: Date, count: number, spanStart: Date, holidays: Holidays = NO_HOLIDAYS): Date[] {
  const days: Date[] = [];
  let cur = clampBackToWorking(anchorEnd, holidays);
  const floor = startOfDay(spanStart).getTime();
  // Guard keras supaya tak pernah infinite walau spanStart aneh.
  let guard = 0;
  while (days.length < count && guard < 100000) {
    if (dayTs(cur) < floor) break;
    days.push(cur); // cur selalu hari kerja (hasil clamp/prevWorking)
    cur = prevWorking(cur, holidays);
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
  holidays: Holidays = NO_HOLIDAYS,
): RunResult {
  if (columns <= 0) return { placed: 0, start: null, end: null };
  const days = workingDaysBackFrom(anchorEnd, columns, spanStart, holidays);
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

/** Kapasitas pertumbuhan bar yang KONSISTEN dengan placeMember: jumlah hari kerja
 *  bebas BERUNTUN mulai dari anchor (Send / Send-1) mundur ke kiri sampai ketemu
 *  hari sibuk pertama (atau spanStart). Inilah berapa kolom yang benar-benar bisa
 *  ditempatkan PENUH di posisi nyata bar — beda dengan "run terpanjang di mana
 *  saja" yang dulu bikin spill over-promise lalu tabrakan pindah ke rekan. */
export function freeRunwayFromAnchor(anchorEnd: Date, spanStart: Date, busy: BusyInterval[], holidays: Holidays = NO_HOLIDAYS): number {
  let cur = clampBackToWorking(anchorEnd, holidays);
  const floor = startOfDay(spanStart).getTime();
  let count = 0;
  let guard = 0;
  while (guard < 100000) {
    guard++;
    if (dayTs(cur) < floor) break;
    if (dayBusy(cur, busy)) break; // hari sibuk pertama → runway berhenti
    count++;
    cur = prevWorking(cur, holidays);
  }
  return count;
}

/** Tepi kanan (end) bar per anggota:
 *  - KOORDINATOR berakhir TEPAT di tanggal Send (dia terakhir — cek project dulu).
 *  - Anggota lain MUNDUR 1 hari kerja dari Send (harus selesai sebelum koor kumpul).
 */
export function memberAnchorEnd(anchorDate: Date, isCoordinator: boolean | undefined, holidays: Holidays = NO_HOLIDAYS): Date {
  const send = clampBackToWorking(anchorDate, holidays);
  return isCoordinator ? send : prevWorking(send, holidays);
}

// ── PLACE: penempatan naif (tanpa clamp) untuk Stage 2 ────────────────────────

/**
 * Tempatkan tiap anggota: end = Send (clamp ke weekday), start = (cols-1) hari
 * kerja sebelum end. TIDAK memeriksa tabrakan (itu tugas resolveCollisions);
 * berguna untuk preview "happy path".
 */
export function placeBars(anchorDate: Date, members: StaffingMemberInput[], holidays: Holidays = NO_HOLIDAYS): Placement[] {
  const sendEnd = clampBackToWorking(anchorDate, holidays);
  return members.map((m) => {
    const cols = Math.max(0, m.allocatedColumns ?? 0);
    if (cols <= 0) {
      return {
        memberId: m.id, employeeId: m.employeeId, allocatedColumns: 0, placedColumns: 0,
        start: null, end: null, isCoordinator: !!m.isCoordinator, coordinatorMarkDate: null,
      };
    }
    const end = memberAnchorEnd(anchorDate, m.isCoordinator, holidays); // koor=Send, lain=Send-1
    const start = subtractWorkingDays(end, cols - 1, holidays);
    return {
      memberId: m.id, employeeId: m.employeeId, allocatedColumns: cols, placedColumns: cols,
      start, end,
      isCoordinator: !!m.isCoordinator,
      coordinatorMarkDate: m.isCoordinator ? sendEnd : null,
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
  holidays: Holidays = NO_HOLIDAYS,
): Placement[] {
  const sendEnd = clampBackToWorking(anchorDate, holidays);
  return members.map((m) => {
    const cols = Math.max(0, m.allocatedColumns ?? 0);
    const end = memberAnchorEnd(anchorDate, m.isCoordinator, holidays); // koor=Send, lain=Send-1
    const r = placeMember(cols, end, spanStart, busyByEmployee[m.employeeId] ?? [], holidays);
    return {
      memberId: m.id,
      employeeId: m.employeeId,
      allocatedColumns: cols,
      placedColumns: r.placed,
      start: r.start,
      end: r.end,
      isCoordinator: !!m.isCoordinator,
      coordinatorMarkDate: m.isCoordinator && r.end ? sendEnd : null,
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
  /** Hari libur (timestamp startOfDay) yang juga dilewati seperti weekend. */
  holidays?: Holidays;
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
  const { anchorDate, spanStart, members, busyByEmployee, candidatePool = [], budget, holidays = NO_HOLIDAYS } = input;
  const sendEnd = clampBackToWorking(anchorDate, holidays); // tepi kanan koordinator (Send)
  const busyOf = (empId: string) => busyByEmployee[empId] ?? [];
  const warnings: string[] = [];

  if (dayTs(sendEnd) < dayTs(spanStart)) {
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
    const r = placeMember(cols, memberAnchorEnd(anchorDate, m.isCoordinator, holidays), spanStart, busyOf(m.employeeId), holidays);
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
          const spare = Math.max(0, freeRunwayFromAnchor(memberAnchorEnd(anchorDate, a.isCoordinator, holidays), spanStart, busyOf(a.employeeId), holidays) - cur);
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
        const cap = freeRunwayFromAnchor(memberAnchorEnd(anchorDate, false, holidays), spanStart, busyOf(cand.employeeId), holidays);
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
    const r = placeMember(m.allocatedColumns, memberAnchorEnd(anchorDate, m.isCoordinator, holidays), spanStart, busyOf(m.employeeId), holidays);
    return {
      memberId: m.id,
      employeeId: m.employeeId,
      allocatedColumns: m.allocatedColumns,
      placedColumns: r.placed,
      start: r.start,
      end: r.end,
      isCoordinator: !!m.isCoordinator,
      coordinatorMarkDate: m.isCoordinator && r.end ? sendEnd : null,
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

// ── SPLIT: distribusi kolom sadar-kapasitas + bobot ───────────────────────────

export interface DistributeMemberInput {
  id: string;
  /** Batas kolom yang BISA ditempatkan orang ini (free runway dari Send). */
  capacity: number;
  /** Bobot porsi relatif. Default 1 = rata. 0 = hanya penyerap sisa terakhir.
   *  Mode spec-driven mengisi ini dari jam ProjectSpec per tipe specialist. */
  weight?: number;
  isCoordinator?: boolean;
}

export interface DistributeResult {
  allocations: { id: string; columns: number }[];
  /** Kolom budget yang tak muat di kapasitas siapa pun. */
  unplaceable: number;
}

/**
 * Bagi `budget` kolom ke anggota dengan WATER-FILLING:
 *  - tak pernah melebihi `capacity` tiap orang (free runway) → minim tabrakan,
 *  - proporsional terhadap `weight` (default rata),
 *  - koordinator diprioritaskan saat seri,
 *  - bila semua yang berbobot penuh, anggota weight-0 menyerap sisa (budget tak terbuang),
 *  - sisa yang benar-benar tak muat → `unplaceable` (disurface, tak dibuang diam-diam).
 *
 * Murni & deterministik (tak ada Date/IO). Mode A (rata): semua weight=1. Mode B
 * (spec-driven): weight = porsi jam spesifikasi. Keduanya cap ke kapasitas nyata.
 */
export function distributeColumns(budget: number, members: DistributeMemberInput[]): DistributeResult {
  const B = Math.max(0, Math.floor(budget));
  const alloc = new Map(members.map((m) => [m.id, 0]));
  const cap = new Map(members.map((m) => [m.id, Math.max(0, Math.floor(m.capacity))]));
  const rawW = new Map(members.map((m) => [m.id, m.weight != null && m.weight > 0 ? m.weight : 0]));
  const anyPositive = [...rawW.values()].some((w) => w > 0);
  // Bobot efektif: bila tak ada bobot positif sama sekali → semua dianggap rata.
  const weightOf = (id: string) => (anyPositive ? (rawW.get(id) as number) : 1);
  const effW = (id: string) => { const w = weightOf(id); return w > 0 ? w : 1; };

  let placed = 0;
  const maxGuard = B * members.length + members.length + 10;
  let guard = 0;
  while (placed < B && guard++ < maxGuard) {
    // Kandidat berbobot dengan kapasitas tersisa.
    let cand = members.filter((m) => (alloc.get(m.id) as number) < (cap.get(m.id) as number) && weightOf(m.id) > 0);
    if (cand.length === 0) {
      // Semua yang berbobot penuh → biarkan anggota weight-0 menyerap sisa budget (rata).
      cand = members.filter((m) => (alloc.get(m.id) as number) < (cap.get(m.id) as number));
      if (cand.length === 0) break; // benar-benar tak ada kapasitas → sisanya unplaceable
    }
    // Pilih yang paling "tertinggal" dari porsi idealnya (rasio alloc/bobot terkecil).
    let best = cand[0];
    let bestRatio = (alloc.get(best.id) as number) / effW(best.id);
    for (let i = 1; i < cand.length; i++) {
      const m = cand[i];
      const ratio = (alloc.get(m.id) as number) / effW(m.id);
      if (ratio < bestRatio - 1e-9) { best = m; bestRatio = ratio; continue; }
      if (Math.abs(ratio - bestRatio) <= 1e-9) {
        const aCoor = m.isCoordinator ? 0 : 1;
        const bCoor = best.isCoordinator ? 0 : 1;
        if (aCoor < bCoor || (aCoor === bCoor && m.id < best.id)) { best = m; bestRatio = ratio; }
      }
    }
    alloc.set(best.id, (alloc.get(best.id) as number) + 1);
    placed++;
  }

  return {
    allocations: members.map((m) => ({ id: m.id, columns: alloc.get(m.id) as number })),
    unplaceable: B - placed,
  };
}
