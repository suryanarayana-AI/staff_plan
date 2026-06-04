import {
  startOfWeek,
  endOfWeek,
  addDays,
  addWeeks,
  addMonths,
  startOfMonth,
  differenceInDays,
  differenceInWeeks,
  format,
  startOfDay,
  isSameDay,
} from "date-fns";
import type { ViewMode, GanttConfig } from "@/types";
import type { AssignmentWithRelations } from "@/types";

// Day-column defaults chosen so common elements meet WCAG 2.5.8 AA (≥24px
// clickable) and bar labels don't truncate aggressively:
//   Day view  → 64px/day gives a 4-hour leave overlay ≈28px wide (AA ✓)
//   Week view → 168px/week = 24px/day (compact overview, still readable)
//   Hour view → 360px/day = 40px per hour column
export const DAY_WIDTH_DAILY = 64;
export const DAY_WIDTH_WEEKLY = 168;
export const DAY_WIDTH_HOURLY = 360;
// Legacy constant kept for backward compat; live hour column width is
// now derived from config.dayWidth / 9 at render time (continuous zoom).
export const HOUR_COLUMN_WIDTH = DAY_WIDTH_HOURLY / 9;
// Row/bar sizing tuned for readability + comfortable drag targets.
// BAR_HEIGHT 32 is above WCAG AA (24) and close to AAA (44); BAR_GAP 6
// gives visible breathing room when multiple concurrent bars stack.
export const ROW_BASE_HEIGHT = 56;
export const BAR_HEIGHT = 32;
export const BAR_GAP = 6;
export const SIDEBAR_WIDTH = 210;
export const HEADER_HEIGHT = 64;
export const HEADER_HEIGHT_HOUR = 96;

// ─── Continuous zoom (Option C — Hybrid) ──────────────────────────
// Universal zoom scale: px per calendar day. `dayWidth` is derived from
// this, with semantics depending on view mode:
//   week  → dayWidth = pxPerDay * 7  (column spans 7 days)
//   day   → dayWidth = pxPerDay      (column spans 1 day)
//   hour  → dayWidth = pxPerDay      (column spans 1 day, hour sub-columns = /9)
// View mode auto-derives from pxPerDay via thresholds so the header
// granularity stays sane while the canvas scales smoothly.

/** Minimum px/day — avoids squishing the chart into unreadable slivers */
export const MIN_PX_PER_DAY = 6;
/** Maximum px/day — caps hour mode zoom so columns don't become absurdly wide */
export const MAX_PX_PER_DAY = 720;
/** Multiplicative step for keyboard Ctrl +/- (15% per press) */
export const ZOOM_FACTOR = 1.15;
/** pxPerDay >= this ⇒ switch to day mode (from week) */
export const DAY_THRESHOLD_PX_PER_DAY = 25;
/** pxPerDay >= this ⇒ switch to hour mode (from day) */
export const HOUR_THRESHOLD_PX_PER_DAY = 200;

/** Extract the universal px-per-day scale from any GanttConfig */
export function pxPerDayFromConfig(config: GanttConfig): number {
  return config.viewMode === "week" ? config.dayWidth / 7 : config.dayWidth;
}

/** Pick the appropriate view mode for a given zoom scale */
export function modeForPxPerDay(pxPerDay: number): ViewMode {
  if (pxPerDay >= HOUR_THRESHOLD_PX_PER_DAY) return "hour";
  if (pxPerDay >= DAY_THRESHOLD_PX_PER_DAY) return "day";
  return "week";
}

/** Compute dayWidth (column width) given zoom scale + chosen mode */
export function dayWidthFromPxPerDay(pxPerDay: number, mode: ViewMode): number {
  return mode === "week" ? pxPerDay * 7 : pxPerDay;
}

/** Clamp a zoom scale to the allowed range */
export function clampPxPerDay(v: number): number {
  return Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, v));
}

/** Effective header height given the active view mode */
export function getHeaderHeight(viewMode: ViewMode): number {
  return viewMode === "hour" ? HEADER_HEIGHT_HOUR : HEADER_HEIGHT;
}

export function getDefaultConfig(viewMode: ViewMode): GanttConfig {
  const today = new Date();
  if (viewMode === "hour") {
    // Hour view zooms in: ~2-week window centered on today
    const start = startOfWeek(addDays(today, -3), { weekStartsOn: 1 });
    const end = addDays(start, 14);
    return {
      viewMode, startDate: start, endDate: end,
      dayWidth: DAY_WIDTH_HOURLY,
      rowHeight: ROW_BASE_HEIGHT, barHeight: BAR_HEIGHT,
      markWeekends: true, excludeWeekends: false,
    };
  }
  // Konsisten dengan navigasi month-snap (periodForMonth): Day mulai tepat di
  // tgl 1, Week di-snap ke Senin yang memuat tgl 1. Span 20 minggu untuk scroll.
  const first = startOfMonth(today);
  const start = viewMode === "week" ? startOfWeek(first, { weekStartsOn: 1 }) : startOfDay(first);
  const end = addWeeks(start, 20);
  return {
    viewMode,
    startDate: start,
    endDate: end,
    dayWidth: viewMode === "day" ? DAY_WIDTH_DAILY : DAY_WIDTH_WEEKLY,
    rowHeight: ROW_BASE_HEIGHT,
    barHeight: BAR_HEIGHT,
    markWeekends: true,
    excludeWeekends: false,
  };
}

// ── Navigasi periode (snap per-bulan) ────────────────────────────────────────
//
// MASALAH LAMA: navigatePeriod menggeser window dengan jumlah hari/minggu
// TETAP (14 hari / 4 minggu) tanpa menyelaraskan ke batas bulan. Window jadi
// "ngambang" di tengah bulan → header bulan & kolom tampak loncat-loncat di
// dekat awal/akhir bulan, dan label "April 2026" jadi tidak akurat.
//
// MODEL BARU: window selalu MULAI di hari Senin yang memuat tanggal 1 bulan
// anchor. prev/next menggeser anchor TEPAT 1 bulan. Lebar window (span)
// dipertahankan supaya jumlah kolom terlihat tidak berubah. Hasilnya kolom
// & header bulan selalu konsisten di batas bulan.

/** Window {startDate,endDate} untuk satu bulan anchor.
 *  - Day/Hour: start TEPAT di tgl 1 → header bulan mulai bersih tanpa fragmen
 *    bulan sebelumnya (mis. "August 31" sendirian sebelum "September 2026").
 *  - Week: start di-snap ke Senin yang memuat tgl 1 supaya kolom minggu & label
 *    KW tetap rata dengan batas minggu.
 *  span (lebar) diambil dari config supaya tidak berubah. */
function periodForMonth(monthAnchor: Date, config: GanttConfig): { startDate: Date; endDate: Date } {
  const first = startOfMonth(monthAnchor);
  const start = config.viewMode === "week"
    ? startOfWeek(first, { weekStartsOn: 1 })
    : startOfDay(first);
  const span = Math.max(7, differenceInDays(config.endDate, config.startDate));
  return { startDate: start, endDate: addDays(start, span) };
}

/** Bulan anchor dari sebuah config. Day/Hour start = tgl 1; Week start = Senin
 *  on/before tgl 1. Pada kedua kasus tgl 1 berada dalam 7 hari pertama window,
 *  jadi startOfMonth(start + 7 hari) selalu memberi bulan anchor yang benar. */
function anchorMonthOf(config: GanttConfig): Date {
  return startOfMonth(addDays(config.startDate, 7));
}

/** Label periode untuk toolbar — selalu = bulan anchor (akurat & stabil). */
export function getPeriodLabel(config: GanttConfig): string {
  if (config.viewMode === "hour") {
    // Hour view = window 2 minggu, label ikut tengah window.
    return format(addDays(config.startDate, 7), "MMMM yyyy");
  }
  return format(anchorMonthOf(config), "MMMM yyyy");
}

export function navigatePeriod(config: GanttConfig, direction: "prev" | "next"): GanttConfig {
  // Hour view tetap geser per-minggu — bulan terlalu kasar untuk window 2 minggu.
  if (config.viewMode === "hour") {
    const delta = direction === "next" ? 7 : -7;
    return {
      ...config,
      startDate: addDays(config.startDate, delta),
      endDate: addDays(config.endDate, delta),
    };
  }
  // Day & Week view: geser anchor tepat 1 bulan, snap start ke Senin tgl-1.
  const newAnchor = addMonths(anchorMonthOf(config), direction === "next" ? 1 : -1);
  const { startDate, endDate } = periodForMonth(newAnchor, config);
  return { ...config, startDate, endDate };
}

export function navigateToToday(config: GanttConfig): GanttConfig {
  if (config.viewMode === "hour") {
    const totalDays = differenceInDays(config.endDate, config.startDate);
    const start = startOfWeek(addDays(new Date(), -3), { weekStartsOn: 1 });
    return { ...config, startDate: start, endDate: addDays(start, totalDays) };
  }
  // Reset ke bulan berjalan, snap ke batas minggu/bulan.
  const { startDate, endDate } = periodForMonth(new Date(), config);
  return { ...config, startDate, endDate };
}

export function getTodayScrollX(config: GanttConfig): number {
  return Math.max(0, dateToX(new Date(), config) - 200);
}

export function getTotalDays(config: GanttConfig): number {
  return differenceInDays(config.endDate, config.startDate);
}

// ── Exclude-weekends coordinate math (REBUILT — signed) ──────────────────────
//
// BUG LAMA: countWeekdays mengembalikan 0 untuk totalDays<=0, sehingga
// weekdaysFromStart(date) untuk SEMUA tanggal sebelum window = 0 →
// dateToX = 0 → bar dari periode sebelumnya MENUMPUK di tepi kiri (x=0).
//
// PERBAIKAN: index kolom weekday dibuat BERTANDA. Tanggal sebelum
// config.startDate menghasilkan index NEGATIF → bar keluar layar ke kiri
// (sama seperti perilaku mode non-exclude), bukan menumpuk di x=0.

/** Hitung weekday (Mon-Fri) di interval setengah-terbuka [start, start+span).
 *  `span` jumlah hari kalender (>=0). */
function countWeekdaysSpan(start: Date, span: number): number {
  if (span <= 0) return 0;
  const fullWeeks = Math.floor(span / 7);
  let count = fullWeeks * 5;
  for (let i = fullWeeks * 7; i < span; i++) {
    if (!isWeekend(addDays(start, i))) count++;
  }
  return count;
}

/** Jumlah weekday antara dua tanggal (forward, >=0). Dipakai getTotalWidth dst
 *  yang selalu start<=end. */
function countWeekdays(start: Date, end: Date): number {
  const s = startOfDay(start);
  const e = startOfDay(end);
  return countWeekdaysSpan(s, differenceInDays(e, s));
}

/** Index kolom weekday dari config.startDate ke `date` — BERTANDA.
 *  >=0 kalau date di/sesudah start, NEGATIF kalau sebelum start. */
function weekdaysFromStart(date: Date, config: GanttConfig): number {
  const s = startOfDay(config.startDate);
  const d = startOfDay(date);
  const days = differenceInDays(d, s);
  if (days >= 0) return countWeekdaysSpan(s, days);
  // date sebelum start → hitung mundur (weekday di [date, start)), negatif.
  return -countWeekdaysSpan(d, -days);
}

/** Tanggal yang berjarak N weekday dari `start`. N boleh negatif (mundur). */
function addWeekdaysToDate(start: Date, weekdayCount: number): Date {
  let d = startOfDay(start);
  let remaining = Math.abs(weekdayCount);
  const step = weekdayCount >= 0 ? 1 : -1;
  while (remaining > 0) {
    d = addDays(d, step);
    if (!isWeekend(d)) remaining--;
  }
  return d;
}

/** Day-granular views treat each day as a single column (just wider in hour view) */
function isDayGranular(mode: ViewMode): boolean {
  return mode === "day" || mode === "hour";
}

export function getTotalWidth(config: GanttConfig): number {
  if (isDayGranular(config.viewMode)) {
    if (config.excludeWeekends) {
      return countWeekdays(config.startDate, config.endDate) * config.dayWidth;
    }
    return getTotalDays(config) * config.dayWidth;
  }
  return differenceInWeeks(config.endDate, config.startDate) * config.dayWidth;
}

export function dateToX(date: Date, config: GanttConfig): number {
  const days = differenceInDays(startOfDay(date), startOfDay(config.startDate));
  if (isDayGranular(config.viewMode)) {
    if (config.excludeWeekends) {
      return weekdaysFromStart(date, config) * config.dayWidth;
    }
    return days * config.dayWidth;
  }
  return (days / 7) * config.dayWidth;
}

export function xToDate(x: number, config: GanttConfig): Date {
  if (isDayGranular(config.viewMode)) {
    if (config.excludeWeekends) {
      const weekdayIndex = Math.round(x / config.dayWidth);
      // Origin = hari kerja pertama pada/setelah startDate. WAJIB selaras dengan
      // dateToX/weekdaysFromStart (yang menghitung weekday dari awal pekan kerja,
      // karena akhir pekan di depan startDate menyumbang 0). Tanpa clamp ini,
      // jika startDate jatuh di Sabtu/Minggu, addWeekdaysToDate(startDate, 0)
      // mengembalikan hari weekend itu sendiri → tanggal meleset 1 kolom ke
      // KIRI saat drag/resize. Navigasi month-snap memulai window di tgl 1 yang
      // sering jatuh di akhir pekan, jadi bug ini sering muncul.
      const origin = clampToWeekday(config.startDate, "start");
      return addWeekdaysToDate(origin, weekdayIndex);
    }
    return addDays(config.startDate, Math.round(x / config.dayWidth));
  }
  return addDays(config.startDate, Math.round((x / config.dayWidth) * 7));
}

export function snapToGrid(x: number, config: GanttConfig): number {
  if (isDayGranular(config.viewMode)) return Math.round(x / config.dayWidth) * config.dayWidth;
  const snap = config.dayWidth / 7;
  return Math.round(x / snap) * snap;
}

export function getHeaderDates(config: GanttConfig): { date: Date; label: string; subLabel: string }[] {
  const dates: { date: Date; label: string; subLabel: string }[] = [];
  if (isDayGranular(config.viewMode)) {
    for (let i = 0; i < getTotalDays(config); i++) {
      const date = addDays(config.startDate, i);
      if (config.excludeWeekends && isWeekend(date)) continue;
      dates.push({ date, label: format(date, "dd"), subLabel: format(date, "EEE") });
    }
  } else {
    for (let i = 0; i < differenceInWeeks(config.endDate, config.startDate); i++) {
      const ws = addWeeks(config.startDate, i);
      const we = endOfWeek(ws, { weekStartsOn: 1 });
      dates.push({ date: ws, label: `KW ${format(ws, "ww")}`, subLabel: `${format(ws, "dd.MM")} - ${format(we, "dd.MM")}` });
    }
  }
  return dates;
}

/** Hour labels for the 3rd row in hour view (08…16 across each day column) */
export const HOUR_LABELS: string[] = Array.from({ length: 9 }, (_, i) => String(i + 8).padStart(2, "0"));

export function getMonthHeaders(config: GanttConfig): { label: string; x: number; width: number }[] {
  const months: { label: string; x: number; width: number }[] = [];

  if (config.viewMode === "week") {
    // Week view: iterate week-by-week so month boundaries align exactly with
    // week-column edges. Using dateToX (which returns fractional px) on
    // mid-week month boundaries causes label misalignment ("berantakan").
    const totalWeeks = differenceInWeeks(config.endDate, config.startDate);
    let currentMonth = -1;
    let monthStartWeek = 0;

    for (let i = 0; i <= totalWeeks; i++) {
      const weekStart = addWeeks(config.startDate, i);
      const month = weekStart.getMonth();
      if (month !== currentMonth) {
        if (currentMonth !== -1) {
          const x = monthStartWeek * config.dayWidth;
          months.push({
            label: format(addWeeks(config.startDate, monthStartWeek), "MMMM yyyy"),
            x,
            width: i * config.dayWidth - x,
          });
        }
        currentMonth = month;
        monthStartWeek = i;
      }
    }
    // Push last month
    if (monthStartWeek < totalWeeks) {
      const x = monthStartWeek * config.dayWidth;
      months.push({
        label: format(addWeeks(config.startDate, monthStartWeek), "MMMM yyyy"),
        x,
        width: getTotalWidth(config) - x,
      });
    }
  } else {
    // Day / Hour view: iterate day-by-day (i < totalDays, not <=)
    const totalDays = getTotalDays(config);
    let currentMonth = -1, monthStartDate: Date | null = null;
    for (let i = 0; i < totalDays; i++) {
      const date = addDays(config.startDate, i);
      if (config.excludeWeekends && isWeekend(date)) continue;
      const month = date.getMonth();
      if (month !== currentMonth) {
        if (currentMonth !== -1 && monthStartDate) {
          const x = dateToX(monthStartDate, config);
          months.push({ label: format(monthStartDate, "MMMM yyyy"), x, width: dateToX(date, config) - x });
        }
        currentMonth = month;
        monthStartDate = date;
      }
    }
    if (monthStartDate) {
      const x = dateToX(monthStartDate, config);
      months.push({ label: format(monthStartDate, "MMMM yyyy"), x, width: getTotalWidth(config) - x });
    }
  }

  return months;
}

export function isWeekend(date: Date): boolean {
  const d = date.getDay(); return d === 0 || d === 6;
}

/**
 * Lebar gap (px) yang disisipkan di batas minggu saat weekend disembunyikan
 * (excludeWeekends ON) — supaya bar tetap terlihat "terbelah" walau kolom
 * Sabtu-Minggu tidak ada.
 */
export const WEEKEND_SPLIT_GAP = 4;

/**
 * Geser tanggal ke hari kerja terdekat.
 *   • edge "start" → maju ke Senin kalau jatuh di weekend
 *   • edge "end"   → mundur ke Jumat kalau jatuh di weekend
 */
function clampToWeekday(date: Date, edge: "start" | "end"): Date {
  let d = startOfDay(date);
  if (!isWeekend(d)) return d;
  const step = edge === "start" ? 1 : -1;
  while (isWeekend(d)) d = addDays(d, step);
  return d;
}

/**
 * Hitung geometri bar (x + width) untuk satu assignment, dengan akun ke
 * excludeWeekends.
 *
 * MASALAH yang diperbaiki: saat excludeWeekends ON, kolom Sabtu/Minggu hilang.
 * Kalau endDate (atau startDate) jatuh di weekend, dateToX meng-collapse
 * tanggal itu ke kolom hari kerja tetangganya. Formula lama
 * `endX - startX + dayWidth` lalu meng-overshoot tepi kanan ke kolom Senin
 * berikutnya → bar menumpuk dengan assignment sesudahnya walau tanggalnya
 * tidak overlap.
 *
 * FIX: clamp endpoint weekend ke hari kerja terdekat sebelum hitung x/width.
 *
 * @returns { x, width, visible } — visible=false kalau assignment SELURUHNYA
 *          di weekend (tidak punya kolom hari kerja untuk ditampilkan).
 */
export function getBarGeometry(
  start: Date,
  end: Date,
  config: GanttConfig,
): { x: number; width: number; visible: boolean } {
  const cell = isDayGranular(config.viewMode) ? config.dayWidth : config.dayWidth / 7;

  if (isDayGranular(config.viewMode) && config.excludeWeekends) {
    const cs = clampToWeekday(start, "start");
    const ce = clampToWeekday(end, "end");
    // Seluruh rentang di weekend → tidak ada kolom hari kerja.
    if (startOfDay(ce) < startOfDay(cs)) {
      return { x: dateToX(cs, config), width: 0, visible: false };
    }
    const x = dateToX(cs, config);
    const width = dateToX(ce, config) - x + cell;
    return { x, width, visible: true };
  }

  const x = dateToX(start, config);
  const width = dateToX(end, config) - x + cell;
  return { x, width, visible: true };
}

/**
 * Hitung interval "gap weekend" dalam koordinat lokal bar (px relatif ke
 * barX). Dipakai GanttBar untuk men-carve mask sehingga satu assignment yang
 * melewati akhir pekan tampil sebagai beberapa segmen bar terpisah —
 * "membelah diri" tapi tetap SATU assignment di data (visual saja).
 *
 * Dua mode:
 *   • excludeWeekends OFF (kolom weekend terlihat): setiap kolom Sabtu/Minggu
 *     di dalam [start,end] jadi gap penuh → bar putus di akhir pekan, lanjut
 *     lagi di kolom Senin.
 *   • excludeWeekends ON  (kolom weekend disembunyikan): kolom Sat/Min tidak
 *     ada, jadi sisipkan sliver tipis (WEEKEND_SPLIT_GAP px) di tiap batas
 *     Jumat→Senin yang masuk rentang — break tetap terlihat.
 *
 * Hanya berlaku untuk view day-granular (day / hour). View week/month
 * mengembalikan [] (granularitas terlalu kasar untuk belah harian).
 *
 * @param barX   posisi X absolut bar saat ini (curX di GanttBar)
 * @param barW   lebar bar saat ini (curW di GanttBar)
 */
export function computeWeekendGaps(
  start: Date,
  end: Date,
  config: GanttConfig,
  barX: number,
  barW: number,
): { start: number; end: number }[] {
  if (!isDayGranular(config.viewMode) || barW <= 0) return [];
  const dayCell = config.dayWidth;
  const gaps: { start: number; end: number }[] = [];
  const s = startOfDay(start);
  const e = startOfDay(end);
  if (e < s) return [];

  const clamp = (gs: number, ge: number) => {
    const cs = Math.max(0, gs);
    const ce = Math.min(barW, ge);
    if (ce > cs) gaps.push({ start: cs, end: ce });
  };

  if (!config.excludeWeekends) {
    // Carve tiap kolom hari weekend dalam rentang.
    let d = s;
    while (d <= e) {
      if (isWeekend(d)) {
        const nx = dateToX(d, config) - barX;
        clamp(nx, nx + dayCell);
      }
      d = addDays(d, 1);
    }
  } else {
    // Weekend disembunyikan → sisipkan sliver di batas Jumat→Senin.
    let d = s;
    while (d < e) {
      if (d.getDay() === 5) { // Jumat
        let nxt = addDays(d, 1);
        while (isWeekend(nxt)) nxt = addDays(nxt, 1); // → Senin
        if (startOfDay(nxt) <= e) {
          const boundaryX = dateToX(nxt, config) - barX;
          clamp(boundaryX - WEEKEND_SPLIT_GAP / 2, boundaryX + WEEKEND_SPLIT_GAP / 2);
        }
      }
      d = addDays(d, 1);
    }
  }
  return gaps;
}

export function isToday(date: Date): boolean {
  return isSameDay(date, new Date());
}

export const ASSIGNMENT_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  // DAY_OFF is deprecated — kept here so existing bars still render with the
  // correct styling. New "not working" entries should be created via the Izin /
  // Leave modal instead (see LEAVE_COLORS below).
  DAY_OFF:        { bg: "rgba(239, 68, 68, 0.18)",   border: "#EF4444", text: "#EF4444" },
  TRAINING:       { bg: "rgba(245, 158, 11, 0.18)",  border: "#F59E0B", text: "#F59E0B" },
  PROJEKTPLANUNG: { bg: "rgba(99, 102, 241, 0.18)",  border: "#6366F1", text: "#6366F1" },
};

export const LEAVE_COLORS: Record<string, { bg: string; border: string; text: string; label: string }> = {
  SAKIT:        { bg: "rgba(251, 113, 133, 0.45)", border: "#F43F5E", text: "#F43F5E", label: "Sakit" },
  CUTI:         { bg: "rgba(56, 189, 248, 0.45)",  border: "#0EA5E9", text: "#0EA5E9", label: "Cuti" },
  IZIN_PRIBADI: { bg: "rgba(251, 191, 36, 0.45)",  border: "#F59E0B", text: "#F59E0B", label: "Izin Pribadi" },
  DINAS_LUAR:   { bg: "rgba(167, 139, 250, 0.45)", border: "#8B5CF6", text: "#8B5CF6", label: "Dinas Luar" },
};

// Workday window for proportional overlay rendering.
// 08:00 = 480 min, 17:00 = 1020 min, span = 540 min (includes 1h lunch).
export const WORK_DAY_START_MIN = 480;
export const WORK_DAY_END_MIN = 1020;
export const WORK_DAY_SPAN_MIN = WORK_DAY_END_MIN - WORK_DAY_START_MIN;

export type LeavePreset = "FULL" | "AM" | "PM" | "CUSTOM";

export const LEAVE_PRESETS: Record<Exclude<LeavePreset, "CUSTOM">, { startMin: number; endMin: number; label: string; hint: string }> = {
  FULL: { startMin: 480,  endMin: 1020, label: "Full Day", hint: "08:00 – 17:00" },
  AM:   { startMin: 480,  endMin: 720,  label: "Half AM",  hint: "08:00 – 12:00" },
  PM:   { startMin: 780,  endMin: 1020, label: "Half PM",  hint: "13:00 – 17:00" },
};

export function minutesToHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function hhmmToMinutes(s: string): number {
  const [h, m] = s.split(":").map((v) => parseInt(v, 10));
  return (h || 0) * 60 + (m || 0);
}

export function detectPreset(startMin: number, endMin: number): LeavePreset {
  for (const key of ["FULL", "AM", "PM"] as const) {
    const p = LEAVE_PRESETS[key];
    if (p.startMin === startMin && p.endMin === endMin) return key;
  }
  return "CUSTOM";
}

export function leaveHours(startMin: number, endMin: number): number {
  return Math.max(0, endMin - startMin) / 60;
}

export const FULL_WORKDAY_HOURS = WORK_DAY_SPAN_MIN / 60; // 9h baseline incl. 1h lunch

// ─── Leave quota model ───────────────────────────────
// Indonesian labour norms: CUTI tahunan 12 hari, SAKIT ~14 hari (w/ surat dokter),
// IZIN_PRIBADI 2 hari/bulan konservatif, DINAS_LUAR tidak dihitung sebagai kuota.
// Values are per calendar year, day-based (full day = 1, half day = 0.5).
export const LEAVE_QUOTAS: Record<string, number> = {
  CUTI: 12,
  SAKIT: 14,
  IZIN_PRIBADI: 24,
  DINAS_LUAR: 0, // not counted
};

type LeaveRecordLite = {
  id: string;
  employeeId: string;
  date: string | Date;
  startMinute: number;
  endMinute: number;
  leaveType: string;
  status?: string;
};

/**
 * Usage per leave type for one employee, in "day-equivalents" for a given year.
 * Partial-day leaves add fractional days (hours / FULL_WORKDAY_HOURS).
 */
export function computeLeaveUsage(
  employeeId: string,
  leaves: LeaveRecordLite[] | null | undefined,
  year: number = new Date().getFullYear(),
): Record<string, number> {
  const usage: Record<string, number> = { CUTI: 0, SAKIT: 0, IZIN_PRIBADI: 0, DINAS_LUAR: 0 };
  if (!leaves) return usage;
  for (const l of leaves) {
    if (l.employeeId !== employeeId) continue;
    // Rejected records don't consume quota. PENDING + APPROVED both do —
    // pending reserves quota so submitters see accurate remaining days.
    if (l.status === "REJECTED") continue;
    const d = new Date(l.date);
    if (d.getFullYear() !== year) continue;
    const hrs = leaveHours(l.startMinute, l.endMinute);
    const dayFrac = hrs / FULL_WORKDAY_HOURS;
    usage[l.leaveType] = (usage[l.leaveType] || 0) + dayFrac;
  }
  return usage;
}

/**
 * Find leaves that overlap the given window on the same day for the same
 * employee. Used to warn the user before saving a conflicting record.
 */
export function findLeaveConflicts(
  employeeId: string,
  date: Date,
  startMin: number,
  endMin: number,
  leaves: LeaveRecordLite[] | null | undefined,
  excludeId?: string,
): LeaveRecordLite[] {
  if (!leaves) return [];
  const target = startOfDay(date).getTime();
  return leaves.filter((l) => {
    if (l.employeeId !== employeeId) return false;
    if (excludeId && l.id === excludeId) return false;
    if (startOfDay(new Date(l.date)).getTime() !== target) return false;
    return startMin < l.endMinute && endMin > l.startMinute;
  });
}

/**
 * Compute effective working hours on `date` given an array of leaves for that employee,
 * clamped to the workday window. Used to annotate partial-leave days in bar tooltips.
 * Returns { hours, leaveMinutes } where hours = 9 - (leaveMinutes / 60).
 */
export function effectiveHoursOnDate(
  date: Date,
  leaves: { date: string; startMinute: number; endMinute: number }[],
): { hours: number; leaveMinutes: number } {
  const target = startOfDay(date).getTime();
  let leaveMinutes = 0;
  for (const l of leaves) {
    if (startOfDay(new Date(l.date)).getTime() !== target) continue;
    const s = Math.max(l.startMinute, WORK_DAY_START_MIN);
    const e = Math.min(l.endMinute, WORK_DAY_END_MIN);
    if (e > s) leaveMinutes += e - s;
  }
  const hours = Math.max(0, FULL_WORKDAY_HOURS - leaveMinutes / 60);
  return { hours, leaveMinutes };
}

export function getRowHeight(overlapCount: number): number {
  if (overlapCount <= 1) return ROW_BASE_HEIGHT;
  return ROW_BASE_HEIGHT + (overlapCount - 1) * (BAR_HEIGHT + BAR_GAP);
}

// ── Layout engine TUNGGAL (satu sumber kebenaran lane + tinggi baris) ─────────
//
// MASALAH LAMA (penyebab "menumpuk random"): tinggi baris dihitung oleh
// `computeOverlapCounts` (sweep-line, end+1ms) SEDANGKAN posisi Y bar dihitung
// `getBarYPosition` (greedy, overlap inklusif). Dua algoritma beda definisi →
// kadang tidak sinkron → topPad negatif → bar overflow/menumpuk. Random karena
// tergantung data + urutan sort yang tak stabil saat memo di-rebuild.
//
// SOLUSI: SATU fungsi menghitung lane per assignment + jumlah lane. Dipakai
// untuk tinggi baris (via getRowHeight(laneCount)) DAN posisi Y bar (via
// computeBarY). Karena lane < laneCount selalu, bar TIDAK PERNAH overflow.

/**
 * Greedy interval coloring (urut deterministik by start→end→id). Tiap bar
 * diberi lane bebas terendah. Jumlah lane = max overlap (optimal untuk
 * interval). Overlap inklusif di endpoint — konsisten dengan detectConflicts.
 */
export function computeLaneLayout(
  assignments: AssignmentWithRelations[],
): { lanes: Map<string, number>; laneCount: number } {
  const lanes = new Map<string, number>();
  if (!assignments || assignments.length === 0) return { lanes, laneCount: 1 };

  // Sort STABIL & deterministik — tidak bergantung urutan array sumber yang
  // bisa berubah saat re-fetch / re-memo (inilah yang dulu bikin random).
  const sorted = [...assignments].sort((a, b) => {
    const sa = new Date(a.startDate).getTime(), sb = new Date(b.startDate).getTime();
    if (sa !== sb) return sa - sb;
    const ea = new Date(a.endDate).getTime(), eb = new Date(b.endDate).getTime();
    if (ea !== eb) return ea - eb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  // laneEnd[k] = waktu (ms) akhir assignment terakhir di lane k.
  const laneEnd: number[] = [];
  for (const a of sorted) {
    const s = new Date(a.startDate).getTime();
    const e = new Date(a.endDate).getTime();
    let placed = -1;
    for (let k = 0; k < laneEnd.length; k++) {
      // Lane bebas hanya kalau bar ini MULAI setelah lane itu selesai.
      // Sentuhan endpoint (s === laneEnd[k]) = overlap → wajib lane baru.
      if (s > laneEnd[k]) { placed = k; break; }
    }
    if (placed === -1) { placed = laneEnd.length; laneEnd.push(e); }
    else laneEnd[placed] = e;
    lanes.set(a.id, placed);
  }
  return { lanes, laneCount: Math.max(1, laneEnd.length) };
}

/**
 * Posisi Y (px) bar di dalam baris, dari lane + jumlah lane + tinggi baris.
 * Dijamin tidak overflow: rowHeight = getRowHeight(laneCount) dan lane <
 * laneCount, sehingga bar paling bawah selalu muat.
 */
export function computeBarY(lane: number, laneCount: number, rowHeight: number): number {
  const total = Math.max(1, laneCount);
  const topPad = Math.max(4, (rowHeight - total * (BAR_HEIGHT + BAR_GAP) + BAR_GAP) / 2);
  return topPad + lane * (BAR_HEIGHT + BAR_GAP);
}

export function detectConflicts(assignments: AssignmentWithRelations[]): Set<string> {
  const conflictIds = new Set<string>();
  for (let i = 0; i < assignments.length; i++) {
    for (let j = i + 1; j < assignments.length; j++) {
      const a = assignments[i], b = assignments[j];
      if (a.employeeId !== b.employeeId) continue;
      const aS = new Date(a.startDate).getTime(), aE = new Date(a.endDate).getTime();
      const bS = new Date(b.startDate).getTime(), bE = new Date(b.endDate).getTime();
      if (aS <= bE && aE >= bS) { conflictIds.add(a.id); conflictIds.add(b.id); }
    }
  }
  return conflictIds;
}

export function computeRowYOffsets(rowHeights: number[]): number[] {
  const offsets: number[] = [];
  let y = 0;
  for (const h of rowHeights) { offsets.push(y); y += h; }
  return offsets;
}