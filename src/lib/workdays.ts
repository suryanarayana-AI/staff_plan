// ─── Working-day (hari kerja) math — SATU sumber kebenaran ───────────────────
//
// Sebelumnya logika ini terduplikasi: subtractWorkdays/clampToWeekdayBack
// file-local di generate-from-onprocess/route.ts DAN addWeekdaysToDate/isWeekend/
// countWeekdaysSpan/clampToWeekday file-local di gantt-utils.ts. Modul ini jadi
// satu-satunya implementasi; gantt-utils dan route (serta engine staffing
// nanti) mengimpor dari sini. Sengaja plain (tanpa "use client"/server-only)
// supaya aman dipakai di server maupun client.
//
// Konvensi: 1 kolom = 1 HARI KERJA (Sabtu-Minggu dilewati). Belum termasuk
// kalender libur — lihat open question di rencana (v1 = weekend-only).

import { addDays, startOfDay, differenceInDays } from "date-fns";

/** Sabtu (6) atau Minggu (0)? */
export function isWeekend(date: Date): boolean {
  const d = date.getDay();
  return d === 0 || d === 6;
}

/**
 * Geser tanggal ke hari kerja terdekat.
 *   • edge "start" → maju ke Senin kalau jatuh di weekend
 *   • edge "end"   → mundur ke Jumat kalau jatuh di weekend
 */
export function clampToWeekday(date: Date, edge: "start" | "end"): Date {
  let d = startOfDay(date);
  if (!isWeekend(d)) return d;
  const step = edge === "start" ? 1 : -1;
  while (isWeekend(d)) d = addDays(d, step);
  return d;
}

/** Geser ke hari kerja terdekat KE BELAKANG (weekend → Jumat sebelumnya). */
export function clampToWeekdayBack(date: Date): Date {
  return clampToWeekday(date, "end");
}

/** Tanggal yang berjarak N weekday dari `start`. N boleh negatif (mundur). */
export function addWeekdaysToDate(start: Date, weekdayCount: number): Date {
  let d = startOfDay(start);
  let remaining = Math.abs(weekdayCount);
  const step = weekdayCount >= 0 ? 1 : -1;
  while (remaining > 0) {
    d = addDays(d, step);
    if (!isWeekend(d)) remaining--;
  }
  return d;
}

/** Maju n HARI KERJA dari `start` (n dijepit >= 0). */
export function addWorkdays(start: Date, n: number): Date {
  return addWeekdaysToDate(start, Math.max(0, n));
}

/** Mundur n HARI KERJA dari `end` (Sabtu-Minggu tidak dihitung; n dijepit >= 0). */
export function subtractWorkdays(end: Date, n: number): Date {
  return addWeekdaysToDate(end, -Math.max(0, n));
}

/** Hitung weekday (Mon-Fri) di interval setengah-terbuka [start, start+span).
 *  `span` jumlah hari kalender (>=0). */
export function countWeekdaysSpan(start: Date, span: number): number {
  if (span <= 0) return 0;
  const fullWeeks = Math.floor(span / 7);
  let count = fullWeeks * 5;
  for (let i = fullWeeks * 7; i < span; i++) {
    if (!isWeekend(addDays(start, i))) count++;
  }
  return count;
}

/** Jumlah weekday antara dua tanggal (forward, >=0). */
export function countWeekdays(start: Date, end: Date): number {
  const s = startOfDay(start);
  const e = startOfDay(end);
  return countWeekdaysSpan(s, differenceInDays(e, s));
}
