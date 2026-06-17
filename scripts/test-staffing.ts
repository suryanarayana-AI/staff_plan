// Golden + property tests untuk src/lib/staffing.ts (engine murni).
// Jalankan: npm run test:staffing   (atau: npx tsx scripts/test-staffing.ts)
// Tanpa test runner eksternal — pakai node:assert + tsx (sudah ada).

import assert from "node:assert/strict";
import { addDays, startOfDay } from "date-fns";
import { isWeekend, clampToWeekdayBack, subtractWorkdays } from "../src/lib/workdays";
import {
  distributeColumns,
  rebalanceResidual,
  computeDelta,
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
console.log("SPLIT — distributeColumns / rebalanceResidual");

test("distributeColumns(45) = BAGI RATA 8/8/8/7/7/7 (tanpa bobot peran)", () => {
  // 45 / 6 = 7.5 → 7 tiap orang + sisa 3 ke 3 teratas (tie-break) = 8/8/8/7/7/7.
  const r = distributeColumns(45, TEAM_6);
  assert.deepEqual(r.map((x) => x.columns), [8, 8, 8, 7, 7, 7]);
  assert.equal(r.reduce((s, x) => s + x.columns, 0), 45);/
});

test("distributeColumns: dua SPECIALIST setara → 5/5", () => {
  const r = distributeColumns(10, [
    { id: "a", role: "SPECIALIST" },
    { id: "b", role: "SPECIALIST" },
  ]);
  assert.deepEqual(r.map((x) => x.columns), [5, 5]);
});

test("distributeColumns: jumlah == budget untuk berbagai budget (property)", () => {
  for (const b of [0, 1, 7, 13, 44, 45, 100, 333]) {
    const r = distributeColumns(b, TEAM_6);
    assert.equal(r.reduce((s, x) => s + x.columns, 0), b, `budget ${b}`);
  }
});

test("distributeColumns deterministik (panggil 2x sama persis)", () => {
  assert.deepEqual(distributeColumns(45, TEAM_6), distributeColumns(45, TEAM_6));
});

test("rebalanceResidual: kunci 9/9/8/8 → sisa 11 ke tangga+pipa = 9/9/8/8/6/5", () => {
  const r = rebalanceResidual(45, [
    { id: "m1", role: "KOOR_UTAMA", locked: true, columns: 9 },
    { id: "m2", role: "KOOR_PEMBANTU", locked: true, columns: 9 },
    { id: "m3", role: "SPECIALIST", locked: true, columns: 8 },
    { id: "m4", role: "SPECIALIST", locked: true, columns: 8 },
    { id: "m5", role: "SPECIALIST" },
    { id: "m6", role: "SPECIALIST" },
  ]);
  assert.deepEqual(r.map((x) => x.columns), [9, 9, 8, 8, 6, 5]);
  assert.equal(r.reduce((s, x) => s + x.columns, 0), 45);
});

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
