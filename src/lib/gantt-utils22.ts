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

export const DAY_WIDTH_DAILY = 40;
export const DAY_WIDTH_WEEKLY = 120;
export const ROW_BASE_HEIGHT = 48;
export const BAR_HEIGHT = 28;
export const BAR_GAP = 4;
export const SIDEBAR_WIDTH = 210;
export const HEADER_HEIGHT = 64;

export function getDefaultConfig(viewMode: ViewMode): GanttConfig {
  const today = new Date();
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
  const amount = config.viewMode === "day" ? 14 : 4;
  const fn = config.viewMode === "day" ? addDays : addWeeks;
  const delta = direction === "next" ? amount : -amount;
  return {
    ...config,
    startDate: fn(config.startDate, delta),
    endDate: fn(config.endDate, delta),
  };
}

export function navigateToToday(config: GanttConfig): GanttConfig {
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

export function getTotalWidth(config: GanttConfig): number {
  if (config.viewMode === "day") {
    if (config.excludeWeekends) {
      return countWeekdays(config.startDate, config.endDate) * config.dayWidth;
    }
    return getTotalDays(config) * config.dayWidth;
  }
  return differenceInWeeks(config.endDate, config.startDate) * config.dayWidth;
}

export function dateToX(date: Date, config: GanttConfig): number {
  const days = differenceInDays(startOfDay(date), startOfDay(config.startDate));
  if (config.viewMode === "day") {
    if (config.excludeWeekends) {
      return weekdaysFromStart(date, config) * config.dayWidth;
    }
    return days * config.dayWidth;
  }
  return (days / 7) * config.dayWidth;
}

export function xToDate(x: number, config: GanttConfig): Date {
  if (config.viewMode === "day") {
    if (config.excludeWeekends) {
      const weekdayIndex = Math.round(x / config.dayWidth);
      return addWeekdaysToDate(config.startDate, weekdayIndex);
    }
    return addDays(config.startDate, Math.round(x / config.dayWidth));
  }
  return addDays(config.startDate, Math.round((x / config.dayWidth) * 7));
}

export function snapToGrid(x: number, config: GanttConfig): number {
  if (config.viewMode === "day") return Math.round(x / config.dayWidth) * config.dayWidth;
  const snap = config.dayWidth / 7;
  return Math.round(x / snap) * snap;
}

export function getHeaderDates(config: GanttConfig): { date: Date; label: string; subLabel: string }[] {
  const dates: { date: Date; label: string; subLabel: string }[] = [];
  if (config.viewMode === "day") {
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
    // Day view: iterate day-by-day (i < totalDays, not <=)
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
  DAY_OFF: { bg: "#FEE2E2", border: "#EF4444", text: "#991B1B" },
  TRAINING: { bg: "#FEF3C7", border: "#F59E0B", text: "#92400E" },
  PROJEKTPLANUNG: { bg: "#E0E7FF", border: "#6366F1", text: "#3730A3" },
};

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
