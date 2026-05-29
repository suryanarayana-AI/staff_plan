import {
  startOfWeek,
  endOfWeek,
  addDays,
  addWeeks,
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
  const start = startOfWeek(addWeeks(today, -2), { weekStartsOn: 1 });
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

export function navigatePeriod(config: GanttConfig, direction: "prev" | "next"): GanttConfig {
  let amount: number;
  let fn: (d: Date, n: number) => Date;
  if (config.viewMode === "hour") { amount = 7; fn = addDays; }
  else if (config.viewMode === "day") { amount = 14; fn = addDays; }
  else { amount = 4; fn = addWeeks; }
  const delta = direction === "next" ? amount : -amount;
  return {
    ...config,
    startDate: fn(config.startDate, delta),
    endDate: fn(config.endDate, delta),
  };
}

export function navigateToToday(config: GanttConfig): GanttConfig {
  if (config.viewMode === "hour") {
    const totalDays = differenceInDays(config.endDate, config.startDate);
    const start = startOfWeek(addDays(new Date(), -3), { weekStartsOn: 1 });
    return { ...config, startDate: start, endDate: addDays(start, totalDays) };
  }
  const totalWeeks = differenceInWeeks(config.endDate, config.startDate);
  const start = startOfWeek(addWeeks(new Date(), -2), { weekStartsOn: 1 });
  return { ...config, startDate: start, endDate: addWeeks(start, totalWeeks) };
}

export function getTodayScrollX(config: GanttConfig): number {
  return Math.max(0, dateToX(new Date(), config) - 200);
}

export function getTotalDays(config: GanttConfig): number {
  return differenceInDays(config.endDate, config.startDate);
}

/** Count weekdays (Mon-Fri) between two dates */
function countWeekdays(start: Date, end: Date): number {
  const s = startOfDay(start);
  const e = startOfDay(end);
  const totalDays = differenceInDays(e, s);
  if (totalDays <= 0) return 0;
  const fullWeeks = Math.floor(totalDays / 7);
  let count = fullWeeks * 5;
  for (let i = fullWeeks * 7; i < totalDays; i++) {
    const day = addDays(s, i);
    if (!isWeekend(day)) count++;
  }
  return count;
}

/** Count weekdays from config start to a given date */
function weekdaysFromStart(date: Date, config: GanttConfig): number {
  return countWeekdays(config.startDate, date);
}

/** Get the date that is N weekdays from a start date */
function addWeekdaysToDate(start: Date, weekdayCount: number): Date {
  let d = startOfDay(start);
  let remaining = weekdayCount;
  if (remaining <= 0) return d;
  while (remaining > 0) {
    d = addDays(d, 1);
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
      return addWeekdaysToDate(config.startDate, weekdayIndex);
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

export function isToday(date: Date): boolean {
  return isSameDay(date, new Date());
}

export const ASSIGNMENT_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  // DAY_OFF is deprecated — kept here so existing bars still render with the
  // correct styling. New "not working" entries should be created via the Izin /
  // Leave modal instead (see LEAVE_COLORS below).
  DAY_OFF: { bg: "#FEE2E2", border: "#EF4444", text: "#991B1B" },
  TRAINING: { bg: "#FEF3C7", border: "#F59E0B", text: "#92400E" },
  PROJEKTPLANUNG: { bg: "#E0E7FF", border: "#6366F1", text: "#3730A3" },
};

export const LEAVE_COLORS: Record<string, { bg: string; border: string; text: string; label: string }> = {
  SAKIT:        { bg: "rgba(251, 113, 133, 0.55)", border: "#F43F5E", text: "#881337", label: "Sakit" },
  CUTI:         { bg: "rgba(56, 189, 248, 0.55)",  border: "#0EA5E9", text: "#0C4A6E", label: "Cuti" },
  IZIN_PRIBADI: { bg: "rgba(251, 191, 36, 0.55)",  border: "#F59E0B", text: "#78350F", label: "Izin Pribadi" },
  DINAS_LUAR:   { bg: "rgba(167, 139, 250, 0.55)", border: "#8B5CF6", text: "#4C1D95", label: "Dinas Luar" },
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