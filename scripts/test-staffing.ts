// Golden + property tests untuk src/lib/staffing.ts (engine murni).
// Jalankan: npm run test:staffing   (atau: npx tsx scripts/test-staffing.ts)
// Tanpa test runner eksternal — pakai node:assert + tsx (sudah ada).

import assert from "node:assert/strict";
import { addDays, startOfDay } from "date-fns";
import { isWeekend, clampToWeekdayBack, subtractWorkdays } from "../src/lib/workdays";
import {
  computeDelta,
  distributeColumns,
  placeBars,
  placeTeam,
  detectMemberCollisions,
  resolveCollisions,
  type StaffingMemberInput,
  type BusyInterval,
} from "../src/lib/staffing";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log("  ✓ " + name);
    passed++;
  } catch (e) {
    console.error("  ✗ " + name + "\n      " + (e as Error).message);
    failed++;
  }
}

// Helper: jumlah HARI KERJA inklusif antara start..end.
function countWorkdaysInclusive(start: Date, end: Date): number {
  let n = 0;
  const e = startOfDay(end).getTime();
  for (let d = startOfDay(start); d.getTime() <= e; d = addDays(d, 1)) {
    if (!isWeekend(d)) n++;
  }
  return n;
}

// Anchor tetap (deterministik). Clamp ke weekday di dalam engine.
const ANCHOR = new Date(2026, 5, 19); // 19 Juni 2026
const SEND = clampToWeekdayBack(ANCHOR);        // tepi kanan koordinator
const MEMBER_END = subtractWorkdays(SEND, 1);   // anggota non-koor: mundur 1 hari kerja
const SPAN_START = subtractWorkdays(SEND, 80);  // generous

const TEAM_6: StaffingMemberInput[] = [
  { id: "m1", employeeId: "e1", role: "KOOR_UTAMA", isCoordinator: true, allocatedColumns: 9 },
  { id: "m2", employeeId: "e2", role: "KOOR_PEMBANTU", allocatedColumns: 9 },
  { id: "m3", employeeId: "e3", role: "SPECIALIST", specialistType: "ATAP", allocatedColumns: 8 },
  { id: "m4", employeeId: "e4", role: "SPECIALIST", specialistType: "FENSTER", allocatedColumns: 8 },
  { id: "m5", employeeId: "e5", role: "SPECIALIST", specialistType: "TANGGA", allocatedColumns: 6 },
  { id: "m6", employeeId: "e6", role: "SPECIALIST", specialistType: "PIPA", allocatedColumns: 5 },
];

function byId(members: { id: string; allocatedColumns: number }[]) {
  return Object.fromEntries(members.map((m) => [m.id, m.allocatedColumns]));
}

// ── SPLIT ─────────────────────────────────────────────────────────────────────
// distributeColumns: water-fill sadar kapasitas + bobot (cap ke free runway).
console.log("SPLIT — distributeColumns");

const sumCols = (r: { allocations: { columns: number }[] }) =>
  r.allocations.reduce((s, a) => s + a.columns, 0);
const colsById = (r: { allocations: { id: string; columns: number }[] }) =>
  Object.fromEntries(r.allocations.map((a) => [a.id, a.columns]));

test("distributeColumns: rata saat kapasitas longgar (jumlah = budget)", () => {
  const members = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, capacity: 100, isCoordinator: id === "a" }));
  const r = distributeColumns(45, members);
  assert.equal(sumCols(r), 45);
  assert.equal(r.unplaceable, 0);
  for (const a of r.allocations) assert.ok(a.columns === 7 || a.columns === 8, `${a.id}=${a.columns} (harus 7/8)`);
});

test("distributeColumns: di-cap ke kapasitas, sisanya ke yang longgar", () => {
  const r = distributeColumns(20, [
    { id: "a", capacity: 2 },
    { id: "b", capacity: 100 },
    { id: "c", capacity: 100 },
  ]);
  const f = colsById(r);
  assert.equal(f["a"], 2, "a di-cap 2");
  assert.equal(f["b"] + f["c"], 18, "sisanya ke b & c");
  assert.equal(r.unplaceable, 0);
});

test("distributeColumns: kapasitas total < budget → unplaceable (tak dibuang diam2)", () => {
  const r = distributeColumns(20, [{ id: "a", capacity: 3 }, { id: "b", capacity: 4 }]);
  assert.equal(sumCols(r), 7);
  assert.equal(r.unplaceable, 13);
  assert.equal(sumCols(r) + r.unplaceable, 20, "invarian: jumlah + unplaceable = budget");
});

test("distributeColumns: bobot spec proporsional (3:1 → 30:10)", () => {
  const r = distributeColumns(40, [
    { id: "x", capacity: 100, weight: 3 },
    { id: "y", capacity: 100, weight: 1 },
  ]);
  const f = colsById(r);
  assert.equal(f["x"], 30);
  assert.equal(f["y"], 10);
});

test("distributeColumns: koordinator menang saat seri", () => {
  const r = distributeColumns(3, [
    { id: "z", capacity: 100, isCoordinator: false },
    { id: "k", capacity: 100, isCoordinator: true },
  ]);
  const f = colsById(r);
  assert.equal(f["k"], 2, "koor dapat unit ganjil");
  assert.equal(f["z"], 1);
});

// ── HOLIDAY ────────────────────────────────────────────────────────────────────
// Hari libur dilewati seperti weekend: bar membentang melewati libur, jumlah
// kolom tetap = hari KERJA (bukan kalender).
console.log("HOLIDAY — placeBars melewati hari libur");

test("placeBars: libur di tengah window digeser (start mundur 1 hari ekstra)", () => {
  const member: StaffingMemberInput = { id: "h", employeeId: "eh", role: "SPECIALIST", allocatedColumns: 3 };
  const noHol = placeBars(ANCHOR, [member]);
  // Tanpa libur: end = Send-1 hari kerja, start = 2 hari kerja sebelum end.
  const baseStart = noHol[0].start as Date;
  const baseEnd = noHol[0].end as Date;
  // Libur tepat 1 hari kerja sebelum end (di dalam window 3 hari).
  const holDay = subtractWorkdays(baseEnd, 1);
  const holidays = new Set([startOfDay(holDay).getTime()]);
  const withHol = placeBars(ANCHOR, [member], holidays);
  assert.equal((withHol[0].end as Date).getTime(), baseEnd.getTime(), "end tak berubah (Send-1, bukan libur)");
  // start mundur 1 hari kerja ekstra karena hari libur tak dihitung sebagai kolom.
  assert.equal((withHol[0].start as Date).getTime(), subtractWorkdays(baseStart, 1).getTime(), "start mundur 1 hari kerja");
});

// ── DELTA ─────────────────────────────────────────────────────────────────────
console.log("DELTA — computeDelta");

test("computeDelta: planned vs budget = +/-/0", () => {
  assert.equal(computeDelta(TEAM_6, 45), 0); // 45-45
  assert.equal(computeDelta(TEAM_6, 47), -2); // under-budget
  assert.equal(computeDelta(TEAM_6, 43), 2); // over-budget
});

// ── PLACE ─────────────────────────────────────────────────────────────────────
console.log("PLACE — placeBars (mundur dari Send, hari kerja)");

test("placeBars: koor end=Send, anggota lain end=Send-1 hari kerja, mark koor", () => {
  const ps = placeBars(ANCHOR, TEAM_6);
  for (const p of ps) {
    assert.ok(p.start && p.end, "punya start/end");
    const expectedEnd = p.isCoordinator ? SEND : MEMBER_END;
    assert.equal((p.end as Date).getTime(), expectedEnd.getTime(), p.isCoordinator ? "koor end=Send" : "anggota end=Send-1");
    assert.ok(!isWeekend(p.start as Date) && !isWeekend(p.end as Date), "ujung weekday");
    assert.equal(countWorkdaysInclusive(p.start as Date, p.end as Date), p.allocatedColumns, "durasi=cols");
  }
  const koor = ps.find((p) => p.memberId === "m1");
  assert.ok(koor?.isCoordinator && koor.coordinatorMarkDate, "koor punya mark");
  assert.equal((koor!.coordinatorMarkDate as Date).getTime(), SEND.getTime(), "mark = Send");
});

test("placeBars: anggota 0 kolom → start/end null", () => {
  const ps = placeBars(ANCHOR, [{ id: "z", employeeId: "ez", role: "SPECIALIST", allocatedColumns: 0 }]);
  assert.equal(ps[0].start, null);
  assert.equal(ps[0].end, null);
});

// ── RESOLVE ────────────────────────────────────────────────────────────────────
console.log("RESOLVE — resolveCollisions (clamp + spill + add-member + UNRESOLVED)");

// Busy yang menutup 2 hari kerja PALING KIRI dari window N-kolom seorang ANGGOTA
// (anchor anggota = Send-1 hari kerja). tangga & pipa di tes adalah specialist.
function leftmostBusy(cols: number): BusyInterval {
  return { start: subtractWorkdays(MEMBER_END, cols - 1), end: subtractWorkdays(MEMBER_END, cols - 2) };
}

test("studi kasus 45 — tangga bentrok 2 → spill ke pipa (9/9/8/8/4/7)", () => {
  const res = resolveCollisions({
    budget: 45,
    anchorDate: ANCHOR,
    spanStart: SPAN_START,
    members: TEAM_6,
    busyByEmployee: { e5: [leftmostBusy(6)] }, // tangga: 2 hari kiri terpakai
  });
  const f = byId(res.finalMembers);
  assert.equal(f["m5"], 4, "tangga 6→4 (clamp)");
  assert.equal(f["m6"], 7, "pipa 5→7 (+2 spill)");
  assert.equal(f["m1"] + f["m2"] + f["m3"] + f["m4"], 34, "lainnya tetap 9/9/8/8");
  assert.equal(res.spills.length, 1);
  assert.deepEqual(res.spills[0], { fromMemberId: "m5", toMemberId: "m6", columns: 2 });
  assert.equal(res.addedMembers.length, 0);
  assert.equal(res.unresolvedColumns, 0);
  assert.equal(res.delta, 0);
  // I4: tak ada placement yang menindih busy.
  assert.equal(detectMemberCollisions(res.placements, { e5: [leftmostBusy(6)] }).length, 0);
});

test("spill akurat — penampung runway-terbatas tak over-promise (tabrakan tak pindah)", () => {
  // pipa "kosong di kiri jauh" TAPI runway dari anchor cuma 5 (busy di posisi 6-7).
  // Sebelum fix: engine pilih pipa (run terpanjang besar) → pipa jadi 7 → kena
  // busy → tabrakan pindah ke pipa. Setelah fix: pipa spare 0 → overflow ke rekan
  // free lain → semua penuh.
  const res = resolveCollisions({
    budget: 45,
    anchorDate: ANCHOR,
    spanStart: SPAN_START,
    members: TEAM_6,
    busyByEmployee: {
      e5: [leftmostBusy(6)], // tangga bentrok 2 → overflow
      e6: [{ start: subtractWorkdays(MEMBER_END, 6), end: subtractWorkdays(MEMBER_END, 5) }], // pipa runway = 5
    },
  });
  for (const p of res.placements) {
    assert.equal(p.placedColumns, p.allocatedColumns, `${p.memberId} harus penuh (got ${p.placedColumns}/${p.allocatedColumns})`);
  }
  assert.equal(res.unresolvedColumns, 0);
  const f = byId(res.finalMembers);
  assert.equal(f["m6"], 5, "pipa tetap 5 (runway penuh, tak menerima spill)");
});

test("studi kasus 45 — tak ada rekan longgar → TAMBAH anggota general (4 + general 2)", () => {
  const pipaStart = subtractWorkdays(MEMBER_END, 4); // window pipa 5 hari (anchor Send-1)
  const res = resolveCollisions({
    budget: 11,
    anchorDate: ANCHOR,
    spanStart: SPAN_START,
    members: [TEAM_6[4], TEAM_6[5]], // hanya tangga(6) + pipa(5)
    busyByEmployee: {
      e5: [leftmostBusy(6)], // tangga bentrok 2
      e6: [{ start: SPAN_START, end: subtractWorkdays(pipaStart, 1) }], // pipa: spare 0
    },
    candidatePool: [{ employeeId: "gen1", specialistType: "GENERAL" }],
  });
  const f = byId(res.finalMembers);
  assert.equal(f["m5"], 4, "tangga 4");
  assert.equal(f["m6"], 5, "pipa tetap 5 (tak bisa serap)");
  assert.equal(res.spills.length, 0, "tak ada spill antar-member");
  assert.equal(res.addedMembers.length, 1);
  assert.deepEqual(res.addedMembers[0], { employeeId: "gen1", specialistType: "GENERAL", columns: 2 });
  assert.equal(res.unresolvedColumns, 0);
});

test("UNRESOLVED — pool kosong → 2 kolom tak tertempatkan (tak dibuang, I1 utuh)", () => {
  const pipaStart = subtractWorkdays(MEMBER_END, 4);
  const res = resolveCollisions({
    budget: 11,
    anchorDate: ANCHOR,
    spanStart: SPAN_START,
    members: [TEAM_6[4], TEAM_6[5]],
    busyByEmployee: {
      e5: [leftmostBusy(6)],
      e6: [{ start: SPAN_START, end: subtractWorkdays(pipaStart, 1) }],
    },
    candidatePool: [], // tak ada yang bisa ditambah
  });
  assert.equal(res.unresolvedColumns, 2);
  assert.ok(res.warnings.some((w) => w.includes("UNRESOLVED")));
});

test("placeTeam: clamp tanpa spill — tangga 6→placed 4, lainnya penuh", () => {
  const ps = placeTeam(ANCHOR, SPAN_START, TEAM_6, { e5: [leftmostBusy(6)] });
  const tangga = ps.find((p) => p.memberId === "m5");
  assert.equal(tangga?.allocatedColumns, 6, "alokasi tetap 6 (tak dipindah)");
  assert.equal(tangga?.placedColumns, 4, "hanya 4 yang muat (sisanya tabrakan)");
  for (const p of ps) {
    if (p.memberId !== "m5") assert.equal(p.placedColumns, p.allocatedColumns, "anggota lain penuh");
  }
});

// ── Property: invarian di semua skenario RESOLVE ──────────────────────────────
console.log("PROPERTY — invarian I1 (kekal kolom) & I4 (tak ada overlap)");

const SCENARIOS: { name: string; input: Parameters<typeof resolveCollisions>[0] }[] = [
  {
    name: "spill",
    input: { budget: 45, anchorDate: ANCHOR, spanStart: SPAN_START, members: TEAM_6, busyByEmployee: { e5: [leftmostBusy(6)] } },
  },
  {
    name: "tanpa tabrakan",
    input: { budget: 45, anchorDate: ANCHOR, spanStart: SPAN_START, members: TEAM_6, busyByEmployee: {} },
  },
  {
    name: "add-member",
    input: {
      budget: 11, anchorDate: ANCHOR, spanStart: SPAN_START, members: [TEAM_6[4], TEAM_6[5]],
      busyByEmployee: { e5: [leftmostBusy(6)], e6: [{ start: SPAN_START, end: subtractWorkdays(MEMBER_END, 5) }] },
      candidatePool: [{ employeeId: "gen1", specialistType: "GENERAL" }],
    },
  },
];

for (const sc of SCENARIOS) {
  test(`I1 kekal — ${sc.name}`, () => {
    const initial = sc.input.members.reduce((s, m) => s + (m.allocatedColumns ?? 0), 0);
    const res = resolveCollisions(sc.input);
    const finalTotal = res.finalMembers.reduce((s, m) => s + m.allocatedColumns, 0);
    assert.equal(finalTotal + res.unresolvedColumns, initial, "sum(final)+unresolved = sum(initial)");
    assert.ok(!res.warnings.some((w) => w.includes("INTERNAL")), "tak ada peringatan invarian internal");
  });
  test(`I4 tak ada overlap final — ${sc.name}`, () => {
    const res = resolveCollisions(sc.input);
    assert.equal(detectMemberCollisions(res.placements, sc.input.busyByEmployee).length, 0);
    for (const p of res.placements) {
      if (p.start && p.end) {
        assert.equal(countWorkdaysInclusive(p.start, p.end), p.placedColumns, "durasi placement = placed");
      }
    }
  });
}

// ── Ringkasan ──────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
