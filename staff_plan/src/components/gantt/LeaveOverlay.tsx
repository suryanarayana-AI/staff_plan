"use client";

import { useRef, useState } from "react";
import { format } from "date-fns";
import type { LeaveWithEmployee, GanttConfig } from "@/types";
import {
  dateToX, LEAVE_COLORS, minutesToHHMM, leaveHours,
  WORK_DAY_START_MIN, WORK_DAY_END_MIN, WORK_DAY_SPAN_MIN, BAR_HEIGHT,
} from "@/lib/gantt-utils";

type Props = {
  leave: LeaveWithEmployee;
  config: GanttConfig;
  rowHeight: number;
  onClick: (leave: LeaveWithEmployee) => void;
  /** Commit a time-range change after drag-to-resize. Receives the new
   *  clamped, 15-minute-snapped start/end minutes. */
  onResize?: (id: string, startMinute: number, endMinute: number) => void;
};

const SNAP_MIN = 15;

export default function LeaveOverlay({ leave, config, rowHeight, onClick, onResize }: Props) {
  const date = new Date(leave.date);
  const cellStart = dateToX(date, config);

  // Width of a single day column on screen
  const dayCellWidth =
    config.viewMode === "day" || config.viewMode === "hour"
      ? config.dayWidth
      : config.dayWidth / 7;

  // Committed minutes clamped to workday window
  const committedStart = Math.max(leave.startMinute, WORK_DAY_START_MIN);
  const committedEnd = Math.min(leave.endMinute, WORK_DAY_END_MIN);

  // Live drag state — while dragging, override committed values so the
  // user sees the overlay follow their pointer in real time.
  const [dragMins, setDragMins] = useState<{ start: number; end: number } | null>(null);
  const dragRef = useRef<{ side: "start" | "end"; startX: number; origStart: number; origEnd: number } | null>(null);

  const startMin = dragMins?.start ?? committedStart;
  const endMin = dragMins?.end ?? committedEnd;
  const startFrac = (startMin - WORK_DAY_START_MIN) / WORK_DAY_SPAN_MIN;
  const endFrac = (endMin - WORK_DAY_START_MIN) / WORK_DAY_SPAN_MIN;

  const x = cellStart + startFrac * dayCellWidth;
  const width = Math.max((endFrac - startFrac) * dayCellWidth - 1, 4);

  const pxPerMinute = dayCellWidth / WORK_DAY_SPAN_MIN;

  const canResize = Boolean(onResize) && width >= 28;

  const beginResize = (e: React.PointerEvent<HTMLDivElement>, side: "start" | "end") => {
    if (!onResize) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      side,
      startX: e.clientX,
      origStart: committedStart,
      origEnd: committedEnd,
    };
    setDragMins({ start: committedStart, end: committedEnd });
  };

  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const deltaMin = Math.round((e.clientX - d.startX) / pxPerMinute / SNAP_MIN) * SNAP_MIN;
    let ns = d.origStart, ne = d.origEnd;
    if (d.side === "start") {
      ns = Math.max(WORK_DAY_START_MIN, Math.min(d.origEnd - SNAP_MIN, d.origStart + deltaMin));
    } else {
      ne = Math.min(WORK_DAY_END_MIN, Math.max(d.origStart + SNAP_MIN, d.origEnd + deltaMin));
    }
    setDragMins({ start: ns, end: ne });
  };

  const endResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    dragRef.current = null;
    const final = dragMins;
    setDragMins(null);
    if (final && onResize && (final.start !== committedStart || final.end !== committedEnd)) {
      onResize(leave.id, final.start, final.end);
    }
  };

  const color = LEAVE_COLORS[leave.leaveType] || LEAVE_COLORS.IZIN_PRIBADI;
  const hrs = leaveHours(leave.startMinute, leave.endMinute);
  const timeLabel = `${minutesToHHMM(leave.startMinute)}–${minutesToHHMM(leave.endMinute)}`;
  const isPartial = hrs < WORK_DAY_SPAN_MIN / 60;
  const status = leave.status ?? "PENDING";
  const isPending = status === "PENDING";
  const isRejected = status === "REJECTED";

  const statusLabel = isPending ? "Menunggu persetujuan"
    : isRejected ? "Ditolak"
    : "Disetujui";

  const tooltip = [
    `${color.label} — ${format(date, "dd MMM yyyy")}`,
    `Status: ${statusLabel}`,
    `${timeLabel} (${hrs.toFixed(hrs % 1 ? 1 : 0)} jam)`,
    isPartial ? "Sisa jam kerja efektif tetap berjalan" : "Full day absence",
    leave.reason ? `Alasan: ${leave.reason}` : "",
  ].filter(Boolean).join("\n");

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClick(leave);
  };

  // Chip label strategy: show time range when there's room, step down to
  // "Xh" summary, then icon-only for very narrow bars.
  let chipLabel = "";
  if (width >= 70) chipLabel = timeLabel;
  else if (width >= 36) chipLabel = `${hrs.toFixed(hrs % 1 ? 1 : 0)}h`;
  // below 36px: icon only

  const showIcon = width >= 22;

  // Status styling — pending: dashed border + dim, rejected: heavy dim +
  // strikethrough overlay, approved: full fidelity (default).
  const borderStyle = isPending ? "dashed" : isPartial ? "dashed" : "solid";
  const borderWidth = isPending ? 2 : 1;
  const overlayOpacity = isRejected ? 0.4 : isPending ? 0.82 : 1;

  return (
    <div
      className="gantt-leave group absolute pointer-events-auto cursor-pointer transition-all hover:opacity-95 flex items-center overflow-hidden"
      style={{
        left: x,
        // Vertically centered at bar height — same footprint as GanttBar so a
        // carve-out leave sits directly on top of its project bar.
        top: Math.max(2, (rowHeight - BAR_HEIGHT) / 2),
        width,
        height: BAR_HEIGHT,
        backgroundColor: color.bg,
        opacity: overlayOpacity,
        // Matches GanttBar's rounded-md (6px) — same container geometry.
        borderRadius: 6,
        border: `${borderWidth}px ${borderStyle} ${color.border}`,
        // Stripe pattern is retained as the semantic marker for "tidak bekerja".
        backgroundImage: `repeating-linear-gradient(135deg, transparent 0 4px, rgba(255,255,255,0.45) 4px 8px)`,
        zIndex: 20,
      }}
      title={tooltip}
      onClick={handleClick}
    >
      {canResize && (
        <>
          <div
            role="separator"
            aria-label="Drag to resize start"
            onPointerDown={(e) => beginResize(e, "start")}
            onPointerMove={onResizeMove}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize z-10 opacity-0 group-hover:opacity-100 transition-opacity"
            style={{ backgroundColor: color.border }}
            title={`Mulai: ${minutesToHHMM(startMin)}`}
          />
          <div
            role="separator"
            aria-label="Drag to resize end"
            onPointerDown={(e) => beginResize(e, "end")}
            onPointerMove={onResizeMove}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize z-10 opacity-0 group-hover:opacity-100 transition-opacity"
            style={{ backgroundColor: color.border }}
            title={`Selesai: ${minutesToHHMM(endMin)}`}
          />
        </>
      )}

      {/* Status indicator — tiny colored dot top-right (skip for APPROVED to
          keep the default, clean state uncluttered). */}
      {status !== "APPROVED" && width >= 18 && (
        <span
          className="absolute top-0.5 right-0.5 flex items-center justify-center rounded-full pointer-events-none"
          style={{
            width: 8,
            height: 8,
            backgroundColor: isRejected ? "#EF4444" : "#F59E0B",
            boxShadow: "0 0 0 1.5px white",
          }}
          aria-label={statusLabel}
        />
      )}

      {/* Rejected: diagonal strikethrough line across the bar */}
      {isRejected && (
        <span
          aria-hidden="true"
          className="absolute inset-x-1 top-1/2 h-px pointer-events-none"
          style={{ backgroundColor: "#991B1B" }}
        />
      )}

      {(showIcon || chipLabel) && (
        <div
          className="flex items-center gap-1 px-2 pointer-events-none whitespace-nowrap"
          style={{ color: color.text }}
        >
          {showIcon && (
            <svg
              className="h-3 w-3 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
              style={{ filter: "drop-shadow(0 1px 0 rgba(255,255,255,0.6))" }}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          )}
          {chipLabel && (
            <span
              className="text-xs font-semibold leading-tight"
              style={{ textShadow: "0 1px 0 rgba(255,255,255,0.65)" }}
            >
              {chipLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
