"use client";

import { useRef, useCallback, useState, useEffect } from "react";
import { addDays, format, startOfDay } from "date-fns";
import type { AssignmentWithRelations, DeadlineMark, GanttConfig, LeaveWithEmployee } from "@/types";
import {
  dateToX, xToDate, snapToGrid, BAR_HEIGHT, getHeaderHeight,
  leaveHours, FULL_WORKDAY_HOURS,
  WORK_DAY_START_MIN, WORK_DAY_SPAN_MIN, isWeekend,
} from "@/lib/gantt-utils";

export type RowLayout = { employeeId: string; top: number; height: number };

type Props = {
  assignment: AssignmentWithRelations;
  x: number;
  y: number;
  width: number;
  color: { bg: string; border: string; text: string };
  label: string;
  config: GanttConfig;
  hasConflict: boolean;
  /** Partial-day leaves (same employee) that fall inside this bar's date range */
  intersectingLeaves?: LeaveWithEmployee[];
  rowLayouts: RowLayout[];
  gridContainerRef: React.RefObject<HTMLDivElement | null>;
  onUpdate: (id: string, start: Date, end: Date, newEmployeeId?: string) => void;
  onDragOverEmployee: (employeeId: string | null) => void;
  onClick: (a: AssignmentWithRelations) => void;
  onContextMenu?: (e: React.MouseEvent, a: AssignmentWithRelations) => void;
};

type DragType = "move" | "resize-left" | "resize-right" | null;

const DEADLINE_MARK_STYLES: Record<Exclude<DeadlineMark, "">, { color: string; label: string }> = {
  ON_TIME: { color: "#059669", label: "Tepat waktu (Sesuai tanggal Send)" },
  LATE_SEND: { color: "#F59E0B", label: "Melewati tanggal Send" },
  OVER_CUSTOMER: { color: "#EF4444", label: "Melewati tanggal To Customer" },
};

type BreakInterval = { start: number; end: number };
type VisualSegment = { left: number; width: number; start: Date; end: Date };

function addBreakInterval(intervals: BreakInterval[], start: number, end: number, maxWidth: number) {
  const s = Math.max(0, start);
  const e = Math.min(maxWidth, end);
  if (e > s) intervals.push({ start: s, end: e });
}

function buildBreakMask(intervals: BreakInterval[], width: number): string | undefined {
  if (intervals.length === 0 || width <= 0) return undefined;
  intervals.sort((a, b) => a.start - b.start);

  const merged: BreakInterval[] = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push({ ...interval });
  }

  const stops: string[] = [];
  let cursor = 0;
  for (const interval of merged) {
    if (interval.start > cursor) stops.push(`black ${cursor}px`, `black ${interval.start}px`);
    stops.push(`transparent ${interval.start}px`, `transparent ${interval.end}px`);
    cursor = interval.end;
  }
  if (cursor < width) stops.push(`black ${cursor}px`, `black ${width}px`);

  return `linear-gradient(to right, ${stops.join(", ")})`;
}

function buildWorkdaySegments(
  assignment: AssignmentWithRelations,
  config: GanttConfig,
  barX: number,
  barWidth: number,
  dayWidth: number,
): VisualSegment[] {
  if (config.excludeWeekends) {
    return [{ left: 0, width: barWidth, start: new Date(assignment.startDate), end: new Date(assignment.endDate) }];
  }

  const segments: VisualSegment[] = [];
  let segmentStart: Date | null = null;
  let segmentEnd: Date | null = null;
  let day = startOfDay(new Date(assignment.startDate));
  const lastDay = startOfDay(new Date(assignment.endDate));

  const flush = () => {
    if (!segmentStart || !segmentEnd) return;
    const left = Math.max(0, dateToX(segmentStart, config) - barX);
    const right = Math.min(barWidth, dateToX(segmentEnd, config) - barX + dayWidth);
    if (right > left) segments.push({ left, width: right - left, start: segmentStart, end: segmentEnd });
    segmentStart = null;
    segmentEnd = null;
  };

  while (day <= lastDay) {
    if (isWeekend(day)) {
      flush();
    } else {
      if (!segmentStart) segmentStart = day;
      segmentEnd = day;
    }
    day = addDays(day, 1);
  }
  flush();

  return segments;
}

// ─── Position computation strategy ───────────────────────────────────────────
//
// Three states for the bar position:
//
//  1. IDLE:      curX = x (prop from parent)
//  2. DRAGGING:  curX = x + dragOffset.x  (follows mouse in real time)
//  3. COMMITTED: curX = committedPos.x    (locked at drop pixel, waiting for
//                                          parent to catch up)
//
// Why "COMMITTED" is needed:
//   On pointerUp we call onUpdate() which triggers a parent state update.
//   That update is async (goes through useUndoRedo → useEffect → setAssignments).
//   Between pointerUp and the parent re-render there are several frames.
//
//   Old bug (Fix 1): Reset offset in pointerUp → bar jumps back to old x for
//   those frames.
//
//   Old bug (Fix 2): Keep offset until parent updates → when parent sends new x
//   (e.g. 300) but offset is still 200, curX = 300+200 = 500 for one frame
//   (overshoot), then useEffect resets offset → curX = 300. Still a glitch.
//
//   This fix: on pointerUp, lock the final pixel position in `committedPos`.
//   Reset offset to 0. curX now uses committedPos instead of x+offset, so it
//   stays exactly at the dropped spot. When parent prop finally catches up,
//   clear committedPos. No frame ever shows the wrong position.
//
// ─────────────────────────────────────────────────────────────────────────────

export default function GanttBar({
  assignment, x, y, width, color, label, config,
  hasConflict, intersectingLeaves, rowLayouts, gridContainerRef,
  onUpdate, onDragOverEmployee, onClick, onContextMenu,
}: Props) {
  // dragType in a REF (not state) so handlePointerMove reads it synchronously.
  // If it were useState, the first few pointermove events would see null and
  // be skipped → mouse moves several px before drag starts → jump on first move.
  const dragTypeRef = useRef<DragType>(null);
  const [isDragging, setIsDragging] = useState(false); // visual only

  // dragOffset: pixel delta from original position while dragging.
  // Stored in both ref (read in handlePointerUp without stale closure) and
  // state (triggers re-render for smooth visual update).
  const dragOffsetRef = useRef({ x: 0, y: 0, width: 0 });
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0, width: 0 });

  // committedPos: locked pixel position set on drop, cleared when parent
  // prop catches up. This is the core fix for the drop glitch.
  // Includes y so vertical cross-row drags don't snap back for 1-2 frames.
  const [committedPos, setCommittedPos] = useState<{ x: number; y: number; w: number } | null>(null);

  const dragRef = useRef({ mouseX: 0, mouseY: 0, barX: x, barWidth: width });
  const didDragRef = useRef(false);

  const setOffset = useCallback((off: { x: number; y: number; width: number }) => {
    dragOffsetRef.current = off;
    setDragOffset(off);
  }, []);

  // Clear committedPos once parent prop updates (i.e. parent has caught up).
  // At this point the props match the committed values, so clearing causes no visual change.
  // Uses a composite key so the dep array length stays stable (avoids HMR warnings).
  const positionKey = `${x}:${y}:${width}`;
  useEffect(() => {
    if (committedPos !== null && dragTypeRef.current === null) {
      const raf = requestAnimationFrame(() => setCommittedPos(null));
      return () => cancelAnimationFrame(raf);
    }
  }, [positionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const getEmployeeAtClientY = useCallback((clientY: number): string | null => {
    if (!gridContainerRef.current) return null;
    const rect = gridContainerRef.current.getBoundingClientRect();
    const relativeY = clientY - rect.top - getHeaderHeight(config.viewMode) + gridContainerRef.current.scrollTop;
    for (const row of rowLayouts) {
      if (relativeY >= row.top && relativeY < row.top + row.height) return row.employeeId;
    }
    return null;
  }, [gridContainerRef, rowLayouts, config.viewMode]);

  // Snap Y: compute the vertical offset to move the bar from its original row
  // to the target employee row. Returns 0 if same row or target not found.
  const getSnappedYOffset = useCallback((clientY: number): number => {
    const targetEmpId = getEmployeeAtClientY(clientY);
    if (!targetEmpId || targetEmpId === assignment.employeeId) return 0;
    const originRow = rowLayouts.find((r) => r.employeeId === assignment.employeeId);
    const targetRow = rowLayouts.find((r) => r.employeeId === targetEmpId);
    if (!originRow || !targetRow) return 0;
    return targetRow.top - originRow.top;
  }, [getEmployeeAtClientY, rowLayouts, assignment.employeeId]);

  const handlePointerDown = useCallback((e: React.PointerEvent, type: DragType) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragTypeRef.current = type;
    setIsDragging(true);
    setCommittedPos(null); // clear any previous commit when starting a new drag
    didDragRef.current = false;
    dragRef.current = { mouseX: e.clientX, mouseY: e.clientY, barX: x, barWidth: width };
    setOffset({ x: 0, y: 0, width: 0 });
  }, [x, width, setOffset]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const type = dragTypeRef.current;
    if (!type) return;

    const deltaX = e.clientX - dragRef.current.mouseX;
    if (Math.abs(deltaX) > 3 || Math.abs(e.clientY - dragRef.current.mouseY) > 3) {
      didDragRef.current = true;
    }

    if (type === "move") {
      const snapped = snapToGrid(dragRef.current.barX + deltaX, config);
      const snappedY = getSnappedYOffset(e.clientY);
      setOffset({ x: snapped - dragRef.current.barX, y: snappedY, width: 0 });
      onDragOverEmployee(getEmployeeAtClientY(e.clientY));
    } else if (type === "resize-left") {
      const snapped = snapToGrid(dragRef.current.barX + deltaX, config);
      const diff = snapped - dragRef.current.barX;
      setOffset({ x: diff, y: 0, width: -diff });
    } else if (type === "resize-right") {
      // Snap the absolute right edge position (not just the delta)
      const snappedRight = snapToGrid(
        dragRef.current.barX + dragRef.current.barWidth + deltaX, config
      );
      setOffset({ x: 0, y: 0, width: snappedRight - (dragRef.current.barX + dragRef.current.barWidth) });
    }
  }, [config, getEmployeeAtClientY, getSnappedYOffset, onDragOverEmployee, setOffset]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    const type = dragTypeRef.current;
    if (!type) return;
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    onDragOverEmployee(null);
    dragTypeRef.current = null;
    setIsDragging(false);

    if (didDragRef.current) {
      const off = dragOffsetRef.current;
      const newX = dragRef.current.barX + off.x;
      const newW = dragRef.current.barWidth + off.width;

      // Lock bar at the exact dropped pixel position (including Y).
      // This prevents any frame from showing the wrong position while
      // the parent async update is in flight.
      setCommittedPos({ x: newX, y: y + off.y, w: newW });

      // Safe to reset offset now — curX will use committedPos, not x+offset.
      setOffset({ x: 0, y: 0, width: 0 });

      // Compute new dates, snap to weekdays (Mon-Fri only)
      const rawStart = xToDate(newX, config);
      const originalEnd = new Date(assignment.endDate);

      if (type === "move") {
        const durationMs = originalEnd.getTime() - new Date(assignment.startDate).getTime();
        const snappedEnd = new Date(rawStart.getTime() + durationMs);
        const newEmployeeId = getEmployeeAtClientY(e.clientY) ?? undefined;
        onUpdate(
          assignment.id, rawStart, snappedEnd,
          newEmployeeId !== assignment.employeeId ? newEmployeeId : undefined
        );
      } else if (type === "resize-left") {
        if (rawStart < originalEnd) onUpdate(assignment.id, rawStart, originalEnd);
      } else if (type === "resize-right") {
        const dayPx = (config.viewMode === "day" || config.viewMode === "hour") ? config.dayWidth : config.dayWidth / 7;
        const rawEnd = xToDate(newX + newW - dayPx, config);
        if (rawEnd >= rawStart) onUpdate(assignment.id, rawStart, rawEnd);
      }
    }
  }, [config, assignment, onUpdate, getEmployeeAtClientY, onDragOverEmployee, setOffset, y]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (!didDragRef.current) onClick(assignment);
  }, [assignment, onClick]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if (!onContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    onContextMenu(e, assignment);
  }, [assignment, onContextMenu]);

  // Final display position:
  //   DRAGGING   → x + dragOffset.x  (follows mouse)
  //   COMMITTED  → committedPos.x    (frozen at drop point, no overshoot)
  //   IDLE       → x                 (driven by parent prop)
  const curX = isDragging
    ? x + dragOffset.x
    : committedPos !== null ? committedPos.x : x;
  const curY = isDragging
    ? y + dragOffset.y
    : committedPos !== null ? committedPos.y : y;
  const curW = Math.max(
    isDragging
      ? width + dragOffset.width
      : committedPos !== null ? committedPos.w : width,
    20
  );

  // Build tooltip — include a compact izin summary for partial-day leaves
  // that fall within this assignment's date range.
  let izinLine = "";
  if (intersectingLeaves && intersectingLeaves.length > 0) {
    const partials = intersectingLeaves.filter(
      (l) => leaveHours(l.startMinute, l.endMinute) < FULL_WORKDAY_HOURS,
    );
    if (partials.length > 0) {
      const totalH = partials.reduce(
        (sum, l) => sum + leaveHours(l.startMinute, l.endMinute),
        0,
      );
      const preview = partials
        .slice(0, 3)
        .map((l) => `${leaveHours(l.startMinute, l.endMinute).toFixed(leaveHours(l.startMinute, l.endMinute) % 1 ? 1 : 0)}h ${format(new Date(l.date), "dd/MM")}`)
        .join(", ");
      const extra = partials.length > 3 ? ` +${partials.length - 3}` : "";
      izinLine = `⏸ Izin parsial: ${totalH.toFixed(totalH % 1 ? 1 : 0)}h total (${preview}${extra})`;
    }
  }

  const deadlineMarkInfo = assignment.deadlineMark
    ? DEADLINE_MARK_STYLES[assignment.deadlineMark as Exclude<DeadlineMark, "">]
    : null;

  const tooltipLines = [
    label,
    `${format(new Date(assignment.startDate), "dd MMM yyyy")} → ${format(new Date(assignment.endDate), "dd MMM yyyy")}`,
    assignment.employee?.name ? `Employee: ${assignment.employee.name}` : "",
    deadlineMarkInfo ? `Mark: ${deadlineMarkInfo.label}` : "",
    assignment.notes ? `Notes: ${assignment.notes}` : "",
    izinLine,
    hasConflict ? "⚠ Scheduling conflict" : "",
  ].filter(Boolean);
  const tooltip = tooltipLines.join("\n");

  // Smart notch — carve the bar visually at every partial-leave interval so
  // the assignment no longer looks continuous across the izin. Uses a
  // mask-image with alternating opaque/transparent stops in local-bar coords.
  const dayCellWidth =
    config.viewMode === "day" || config.viewMode === "hour"
      ? config.dayWidth
      : config.dayWidth / 7;
  const segments = buildWorkdaySegments(assignment, config, curX, curW, dayCellWidth);
  const firstSegment = segments[0];
  const lastSegment = segments[segments.length - 1];

  const getLeaveMask = (segment: VisualSegment): string | undefined => {
    const breaks: BreakInterval[] = [];
    const segmentX = curX + segment.left;
    for (const l of intersectingLeaves || []) {
      const hrs = leaveHours(l.startMinute, l.endMinute);
      if (hrs >= FULL_WORKDAY_HOURS) continue; // full-day leaves hide the bar differently — skip
      const cellX = dateToX(new Date(l.date), config);
      const startFrac = (l.startMinute - WORK_DAY_START_MIN) / WORK_DAY_SPAN_MIN;
      const endFrac = (l.endMinute - WORK_DAY_START_MIN) / WORK_DAY_SPAN_MIN;
      const nx = cellX - segmentX + startFrac * dayCellWidth;
      const nw = (endFrac - startFrac) * dayCellWidth;
      addBreakInterval(breaks, nx, nx + nw, segment.width);
    }

    return buildBreakMask(breaks, segment.width);
  };

  return (
    <div
      className="gantt-bar absolute select-none group"
      style={{ left: curX, top: curY, width: curW, height: BAR_HEIGHT, zIndex: isDragging ? 50 : committedPos !== null ? 40 : 5 }}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      title={!isDragging ? tooltip : undefined}
    >
      {firstSegment && (
        <div
          className="absolute top-0 z-30 h-full w-2 cursor-w-resize"
          style={{ left: firstSegment.left }}
          onPointerDown={(e) => handlePointerDown(e, "resize-left")}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        />
      )}

      {segments.map((segment, index) => {
        const leaveMask = getLeaveMask(segment);
        const isLastSegment = segment === lastSegment;
        const deadlineMarkWidth = Math.min(Math.max(dayCellWidth, 18), segment.width);

        return (
          <div
            key={`${segment.start.toISOString()}-${index}`}
            className="absolute top-0 flex h-full items-center overflow-hidden rounded-md border px-2 text-xs font-medium leading-tight cursor-grab active:cursor-grabbing"
            style={{
              left: segment.left,
              width: segment.width,
              backgroundColor: color.bg,
              borderColor: isDragging ? "#3B82F6" : hasConflict ? "#EF4444" : color.border,
              color: color.text,
              opacity: isDragging ? 0.9 : 1,
              transform: isDragging ? "translateY(-2px)" : undefined,
              transition: isDragging ? undefined : "box-shadow 120ms ease, transform 120ms ease, border-color 120ms ease",
              boxShadow: hasConflict
                ? "0 0 0 1.5px #EF4444"
                : isDragging
                ? "0 8px 18px rgba(0,0,0,0.22), 0 0 0 2px rgba(59,130,246,0.75)"
                : undefined,
              ...(leaveMask
                ? {
                    WebkitMaskImage: leaveMask,
                    maskImage: leaveMask,
                    WebkitMaskSize: "100% 100%",
                    maskSize: "100% 100%",
                  }
                : {}),
            }}
            onPointerDown={(e) => handlePointerDown(e, "move")}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <span className="truncate flex-1">{label}</span>
            {hasConflict && (
              <span className="ml-1 shrink-0 text-red-500" title="Scheduling conflict">
                <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                </svg>
              </span>
            )}
            {deadlineMarkInfo && isLastSegment && (
              <div
                className="pointer-events-none absolute top-0 z-20 flex h-full items-center justify-center"
                style={{
                  right: 0,
                  width: deadlineMarkWidth,
                  color: deadlineMarkInfo.color,
                }}
                aria-hidden="true"
              >
                <svg
                  className="h-full w-full"
                  viewBox="0 0 100 48"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={7}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                >
                  <path d="M4 44L96 4" />
                  <path d="M4 4L96 44" />
                </svg>
              </div>
            )}
          </div>
        );
      })}

      {lastSegment && (
        <div
          className="absolute top-0 z-30 h-full w-2 cursor-e-resize"
          style={{ left: Math.max(0, lastSegment.left + lastSegment.width - 8) }}
          onPointerDown={(e) => handlePointerDown(e, "resize-right")}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        />
      )}
    </div>
  );
}
