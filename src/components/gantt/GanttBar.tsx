"use client";

import { useRef, useCallback, useState, useEffect } from "react";
import { format } from "date-fns";
import type { AssignmentWithRelations, GanttConfig, LeaveWithEmployee } from "@/types";
import {
  dateToX, xToDate, snapToGrid, BAR_HEIGHT, BAR_GAP, ROW_BASE_HEIGHT, getHeaderHeight,
  leaveHours, FULL_WORKDAY_HOURS,
  WORK_DAY_START_MIN, WORK_DAY_SPAN_MIN,
  computeBarY,
} from "@/lib/gantt-utils";

/** Turunkan jumlah lane dari tinggi baris (kebalikan getRowHeight):
 *  height = ROW_BASE_HEIGHT + (laneCount-1)*(BAR_HEIGHT+BAR_GAP). */
function laneCountFromHeight(height: number): number {
  if (height <= ROW_BASE_HEIGHT) return 1;
  return Math.round((height - ROW_BASE_HEIGHT) / (BAR_HEIGHT + BAR_GAP)) + 1;
}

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
      // reset state saat prop (positionKey) berubah — disengaja di effect.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCommittedPos(null);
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
    // Snap bar ke lane TERATAS (lane 0) baris tujuan — bukan mempertahankan
    // offset lane dari baris asal. Tanpa ini, bar dari lane tinggi yang ditarik
    // ke baris dengan lebih sedikit lane akan mengambang di luar grid lane
    // (offset lama > tinggi baris tujuan). `y` = posisi (top) bar saat ini.
    const targetLane0Y = computeBarY(0, laneCountFromHeight(targetRow.height), targetRow.height);
    return (targetRow.top - originRow.top) + targetLane0Y - y;
  }, [getEmployeeAtClientY, rowLayouts, assignment.employeeId, y]);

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

  // React Compiler tak bisa mempertahankan memoization callback ini (membaca
  // ref + setter dari hook); useCallback sengaja dipertahankan.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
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
        // Pertahankan rentang dalam satuan KOLOM (hari kerja saat excludeWeekends,
        // hari kalender saat tidak) memakai pemetaan dateToX/xToDate yang sama.
        // Ini menjaga lebar bar tetap konstan dan ujung selalu mendarat di kolom
        // hari-kerja nyata — bukan akhir pekan yang akan di-clamp & bikin bar
        // "loncat / resize sendiri".
        const spanX =
          dateToX(new Date(assignment.endDate), config) -
          dateToX(new Date(assignment.startDate), config);
        const newEnd = xToDate(newX + spanX, config);
        const newEmployeeId = getEmployeeAtClientY(e.clientY) ?? undefined;
        onUpdate(
          assignment.id, rawStart, newEnd,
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
  }, [config, assignment, onUpdate, getEmployeeAtClientY, onDragOverEmployee, setOffset]);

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

  // Marker staffing yang di-encode applyStaffing ke dalam notes:
  //   [Staffing] / [Staffing|KOOR] / [Staffing|KOOR|Δ+2]
  // Dirender sebagai chip ✕ (koor kumpul @ Send) + Δ (planned-budget) di bar.
  const notesRaw = assignment.notes || "";
  const staffMatch = /^\[Staffing(\|KOOR)?(\|Δ([+-]?\d+))?\]/.exec(notesRaw);
  const isStaffKoor = !!staffMatch && notesRaw.includes("|KOOR");
  const staffDelta = staffMatch && staffMatch[3] !== undefined ? Number(staffMatch[3]) : null;
  const cleanNotes = staffMatch ? notesRaw.replace(/^\[Staffing[^\]]*\]\s*/, "") : notesRaw;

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

  const tooltipLines = [
    label,
    `${format(new Date(assignment.startDate), "dd MMM yyyy")} → ${format(new Date(assignment.endDate), "dd MMM yyyy")}`,
    assignment.employee?.name ? `Employee: ${assignment.employee.name}` : "",
    isStaffKoor ? "✕ Koordinator — kumpul project di tanggal Send" : "",
    staffDelta !== null && staffDelta !== 0
      ? `Δ ${staffDelta > 0 ? `+${staffDelta} (over budget)` : `${staffDelta} (under budget)`}`
      : "",
    cleanNotes ? `Notes: ${cleanNotes}` : "",
    izinLine,
    hasConflict ? "⚠ Scheduling conflict" : "",
  ].filter(Boolean);
  const tooltip = tooltipLines.join("\n");

  // Smart notch — carve the bar visually at every partial-leave interval so
  // the assignment no longer looks continuous across the izin. Uses a
  // mask-image with alternating opaque/transparent stops in local-bar coords.
  //
  // CATATAN: bar TIDAK lagi di-notch di akhir pekan. Standar tool planning
  // profesional (MS Project/TeamGantt): bar digambar utuh & menerus melewati
  // weekend; weekend cukup diarsir tipis di belakang sebagai penanda, bukan
  // memutus bar. Notch hanya untuk cuti parsial (izin) yang memang harus
  // memotong bar.
  const dayCellWidth =
    config.viewMode === "day" || config.viewMode === "hour"
      ? config.dayWidth
      : config.dayWidth / 7;
  const notchMask = (() => {
    if (curW <= 0) return undefined;
    const barX = curX;
    type Notch = { start: number; end: number };
    const notches: Notch[] = [];

    // Carve-out cuti parsial (partial-day leaves) — bar harus terlihat "putus"
    // di jam izin. (Akhir pekan TIDAK di-notch — bar digambar utuh/menerus
    // melewati weekend, sesuai standar tool planning profesional.)
    for (const l of intersectingLeaves ?? []) {
      const hrs = leaveHours(l.startMinute, l.endMinute);
      if (hrs >= FULL_WORKDAY_HOURS) continue; // full-day leaves hide the bar differently — skip
      const cellX = dateToX(new Date(l.date), config);
      const startFrac = (l.startMinute - WORK_DAY_START_MIN) / WORK_DAY_SPAN_MIN;
      const endFrac = (l.endMinute - WORK_DAY_START_MIN) / WORK_DAY_SPAN_MIN;
      const nx = cellX - barX + startFrac * dayCellWidth;
      const nw = (endFrac - startFrac) * dayCellWidth;
      const s = Math.max(0, nx);
      const e = Math.min(curW, nx + nw);
      if (e > s) notches.push({ start: s, end: e });
    }

    if (notches.length === 0) return undefined;
    notches.sort((a, b) => a.start - b.start);
    // Merge touching/overlapping intervals
    const merged: Notch[] = [];
    for (const n of notches) {
      const last = merged[merged.length - 1];
      if (last && n.start <= last.end) last.end = Math.max(last.end, n.end);
      else merged.push({ ...n });
    }
    const stops: string[] = [];
    let cursor = 0;
    for (const n of merged) {
      if (n.start > cursor) stops.push(`black ${cursor}px`, `black ${n.start}px`);
      stops.push(`transparent ${n.start}px`, `transparent ${n.end}px`);
      cursor = n.end;
    }
    if (cursor < curW) stops.push(`black ${cursor}px`, `black ${curW}px`);
    return `linear-gradient(to right, ${stops.join(", ")})`;
  })();

  return (
    <div
      className="gantt-bar absolute select-none group"
      style={{ left: curX, top: curY, width: curW, height: BAR_HEIGHT, zIndex: isDragging ? 50 : committedPos !== null ? 40 : 5 }}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      title={!isDragging ? tooltip : undefined}
    >
      {/* Left resize handle */}
      <div
        className="absolute left-0 top-0 z-10 h-full w-2 cursor-w-resize"
        onPointerDown={(e) => handlePointerDown(e, "resize-left")}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />
      
      {/* Bar body */}
      <div
        className="flex h-full items-center overflow-hidden rounded-md border px-2 text-xs font-medium leading-tight cursor-grab active:cursor-grabbing"
        style={{
          backgroundColor: color.bg,
          borderColor: hasConflict ? "#EF4444" : color.border,
          color: color.text,
          opacity: isDragging ? 0.9 : 1,
          boxShadow: hasConflict
            ? "0 0 0 1.5px #EF4444"
            : isDragging
            ? "0 4px 12px rgba(0,0,0,0.15), 0 0 0 1px rgba(59,130,246,0.5)"
            : undefined,
          // Mask carves out notches where partial-day leaves intersect this
          // bar, so the assignment visibly "breaks" over the izin window.
          ...(notchMask
            ? {
                WebkitMaskImage: notchMask,
                maskImage: notchMask,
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
        {isStaffKoor && (
          <span className="ml-1 shrink-0 font-bold leading-none" title="Koordinator — kumpul project di tanggal Send">
            ✕
          </span>
        )}
        {staffDelta !== null && staffDelta !== 0 && (
          <span
            className="ml-1 shrink-0 rounded px-1 text-[10px] font-semibold leading-tight"
            title="Δ = Planned − Budget (Collum)"
            style={{
              background: staffDelta > 0 ? "rgba(220,38,38,0.15)" : "rgba(180,83,9,0.15)",
              color: staffDelta > 0 ? "#dc2626" : "#b45309",
            }}
          >
            {staffDelta > 0 ? `+${staffDelta}` : staffDelta}
          </span>
        )}
        {hasConflict && (
          <span className="ml-1 shrink-0 text-red-500" title="Scheduling conflict">
            <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
            </svg>
          </span>
        )}
      </div>

      {/* Right resize handle */}
      <div
        className="absolute right-0 top-0 z-10 h-full w-2 cursor-e-resize"
        onPointerDown={(e) => handlePointerDown(e, "resize-right")}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />
    </div>
  );
}