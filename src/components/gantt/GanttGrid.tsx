"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import GanttBar, { type RowLayout } from "./GanttBar";
import LeaveOverlay from "./LeaveOverlay";
import type { Employee, Project, AssignmentWithRelations, GanttConfig, LeaveWithEmployee } from "@/types";
import {
  dateToX, xToDate, getHeaderDates, isWeekend, isToday,
  ASSIGNMENT_COLORS, BAR_HEIGHT, BAR_GAP, computeRowYOffsets, getBarGeometry,
  computeBarY,
} from "@/lib/gantt-utils";
import { startOfDay } from "date-fns";

const VIRTUAL_BUFFER = 4;

type Props = {
  employees: Employee[];
  projects: Project[];
  assignmentsByEmployee: Record<string, AssignmentWithRelations[]>;
  /** Lane layout per employee (lane index per assignment + jumlah lane).
   *  Sumber kebenaran tunggal — sama dengan yang dipakai untuk tinggi baris. */
  laneLayoutByEmployee: Record<string, { lanes: Map<string, number>; laneCount: number }>;
  leavesByEmployee: Record<string, LeaveWithEmployee[]>;
  config: GanttConfig;
  rowHeights: number[];
  conflictIds: Set<string>;
  dragTargetEmployeeId: string | null;
  scrollTop: number;
  viewportHeight: number;
  gridContainerRef: React.RefObject<HTMLDivElement | null>;
  onBarUpdate: (id: string, start: Date, end: Date, newEmployeeId?: string) => void;
  onBarClick: (a: AssignmentWithRelations) => void;
  onEmptyClick: (employeeId: string, date: Date) => void;
  onDragOverEmployee: (id: string | null) => void;
  onLeaveClick: (leave: LeaveWithEmployee) => void;
  onLeaveResize?: (id: string, startMinute: number, endMinute: number) => void;
  onCellContextMenu?: (e: React.MouseEvent, employeeId: string, date: Date) => void;
  onBarContextMenu?: (e: React.MouseEvent, a: AssignmentWithRelations, date: Date) => void;
  onShiftRangeLeave?: (employeeId: string, startDate: Date, endDate: Date) => void;
};

export default function GanttGrid({
  employees, projects, assignmentsByEmployee, laneLayoutByEmployee, leavesByEmployee, config, rowHeights,
  conflictIds, dragTargetEmployeeId,
  scrollTop, viewportHeight, gridContainerRef,
  onBarUpdate, onBarClick, onEmptyClick, onDragOverEmployee, onLeaveClick,
  onLeaveResize, onCellContextMenu, onBarContextMenu, onShiftRangeLeave,
}: Props) {
  const dates = getHeaderDates(config);
  const yOffsets = useMemo(() => computeRowYOffsets(rowHeights), [rowHeights]);
  const totalHeight = rowHeights.reduce((s, h) => s + h, 0);
  const projectsById = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);

  const rowLayouts = useMemo<RowLayout[]>(() =>
    employees.map((emp, i) => ({ employeeId: emp.id, top: yOffsets[i], height: rowHeights[i] })),
    [employees, yOffsets, rowHeights]
  );

  const { firstVisible, lastVisible } = useMemo(() => {
    let first = 0, last = employees.length - 1;
    for (let i = 0; i < employees.length; i++) {
      if (yOffsets[i] + rowHeights[i] >= scrollTop) { first = Math.max(0, i - VIRTUAL_BUFFER); break; }
    }
    for (let i = employees.length - 1; i >= 0; i--) {
      if (yOffsets[i] <= scrollTop + viewportHeight) { last = Math.min(employees.length - 1, i + VIRTUAL_BUFFER); break; }
    }
    return { firstVisible: first, lastVisible: last };
  }, [employees.length, yOffsets, rowHeights, scrollTop, viewportHeight]);

  const paddingTop = yOffsets[firstVisible] ?? 0;
  const paddingBottom = totalHeight - (yOffsets[lastVisible] ?? totalHeight) - (rowHeights[lastVisible] ?? 0);

  const [shiftDrag, setShiftDrag] = useState<{ employeeId: string; startDate: Date; endDate: Date } | null>(null);
  const shiftDragRef = useRef<{ employeeId: string; startDate: Date; endDate: Date; pointerId: number } | null>(null);

  const handleRowPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>, employeeId: string) => {
    if (!e.shiftKey || e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest(".gantt-bar") || t.closest(".gantt-leave")) return;
    if (!onShiftRangeLeave) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const date = xToDate(e.clientX - rect.left, config);
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    shiftDragRef.current = { employeeId, startDate: date, endDate: date, pointerId: e.pointerId };
    setShiftDrag({ employeeId, startDate: date, endDate: date });
  }, [config, onShiftRangeLeave]);

  const handleRowPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = shiftDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const date = xToDate(e.clientX - rect.left, config);
    if (date.getTime() === d.endDate.getTime()) return;
    d.endDate = date;
    setShiftDrag({ employeeId: d.employeeId, startDate: d.startDate, endDate: date });
  }, [config]);

  const handleRowPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = shiftDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    shiftDragRef.current = null;
    setShiftDrag(null);
    if (!onShiftRangeLeave) return;
    const s = d.startDate <= d.endDate ? d.startDate : d.endDate;
    const eDate = d.startDate <= d.endDate ? d.endDate : d.startDate;
    if (s.getTime() === eDate.getTime()) return;
    onShiftRangeLeave(d.employeeId, s, eDate);
  }, [onShiftRangeLeave]);

  const handleRowClick = useCallback((e: React.MouseEvent<HTMLDivElement>, employeeId: string) => {
    if (e.shiftKey) return;
    const t = e.target as HTMLElement;
    if (t.closest(".gantt-bar") || t.closest(".gantt-leave")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onEmptyClick(employeeId, xToDate(e.clientX - rect.left, config));
  }, [config, onEmptyClick]);

  const handleRowContextMenu = useCallback((e: React.MouseEvent<HTMLDivElement>, employeeId: string) => {
    const t = e.target as HTMLElement;
    if (t.closest(".gantt-bar") || t.closest(".gantt-leave")) return;
    if (!onCellContextMenu) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    onCellContextMenu(e, employeeId, xToDate(e.clientX - rect.left, config));
  }, [config, onCellContextMenu]);

  const handleBarContextMenu = useCallback((e: React.MouseEvent, a: AssignmentWithRelations) => {
    if (!onBarContextMenu) return;
    const row = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-gantt-row]");
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const date = xToDate(e.clientX - rect.left, config);
    onBarContextMenu(e, a, date);
  }, [config, onBarContextMenu]);

  // getBarYPosition lama (greedy lokal) DIHAPUS — posisi Y kini diambil dari
  // laneLayoutByEmployee (sumber tunggal yang sama dengan tinggi baris),
  // dipetakan via computeBarY. Tidak ada lagi kemungkinan tinggi-baris vs
  // posisi-bar tidak sinkron → tidak ada "menumpuk random".

  const getBarColor = (assignment: AssignmentWithRelations) => {
    const typeColor = ASSIGNMENT_COLORS[assignment.type];
    if (typeColor) return typeColor;
    const c = assignment.project?.color || "#94A3B8";
    const r = parseInt(c.slice(1, 3), 16);
    const g = parseInt(c.slice(3, 5), 16);
    const b = parseInt(c.slice(5, 7), 16);
    // Google Calendar / Linear pattern:
    // bg  = warna dengan opacity 18–20% → subtle tint, tidak neon
    // border = warna penuh → kontur yang jelas
    // text = warna penuh → terbaca di atas bg muted di light & dark mode
    return {
      bg: `rgba(${r},${g},${b},0.18)`,
      border: c,
      text: c,
    };
  };

  const getBarLabel = (assignment: AssignmentWithRelations) => {
    if (assignment.type === "DAY_OFF") return "Day Off";
    if (assignment.type === "TRAINING") return "Training";
    if (assignment.type === "PROJEKTPLANUNG") return "Projektplanung";
    const project = assignment.projectId ? projectsById.get(assignment.projectId) ?? assignment.project : assignment.project;
    if (project) return project.planningLabel || [project.coordinator, project.code, project.name].filter(Boolean).join(" - ");
    return "Unassigned";
  };

  const visibleEmployees = employees.slice(firstVisible, lastVisible + 1);

  if (employees.length === 0) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <svg
            className="mx-auto h-10 w-10"
            style={{ color: "var(--border)" }}
            fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197m13.5-9a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z" />
          </svg>
          <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>No employees match the current filter.</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Try adjusting or clearing the filters above.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative" style={{ height: totalHeight }}>
      {paddingTop > 0 && <div style={{ height: paddingTop }} />}

      {visibleEmployees.map((emp, vi) => {
        const i = firstVisible + vi;
        const empAssignments = assignmentsByEmployee[emp.id] || [];
        const empLeaves = leavesByEmployee[emp.id] || [];
        const empLayout = laneLayoutByEmployee[emp.id] || { lanes: new Map<string, number>(), laneCount: 1 };
        const isDragTarget = dragTargetEmployeeId === emp.id;

        return (
          <div
            key={emp.id}
            data-gantt-row={emp.id}
            className="relative cursor-pointer"
            style={{ height: rowHeights[i], borderBottom: "1px solid var(--border-subtle)" }}
            onClick={(e) => handleRowClick(e, emp.id)}
            onContextMenu={(e) => handleRowContextMenu(e, emp.id)}
            onPointerDown={(e) => handleRowPointerDown(e, emp.id)}
            onPointerMove={handleRowPointerMove}
            onPointerUp={handleRowPointerUp}
            onPointerCancel={handleRowPointerUp}
          >
            {/* Column backgrounds */}
            <div className="absolute inset-0 flex pointer-events-none">
              {dates.map((d, j) => {
                const weekend = config.viewMode === "day" && isWeekend(d.date);
                const marked = weekend && config.markWeekends;
                const todayCol = isToday(d.date);

                // Weekend selalu diberi arsiran abu-abu netral tipis (bg-subtle)
                // sebagai penanda hari non-kerja — standar tool planning. Jika
                // "Mark weekends" aktif, highlight lebih kuat (weekend-bg).
                let bg = "transparent";
                if (todayCol) bg = "var(--today-bg)";
                else if (marked) bg = "var(--weekend-bg)";
                else if (weekend) bg = "var(--bg-subtle)";

                return (
                  <div
                    key={j}
                    style={{
                      width: config.dayWidth,
                      minWidth: config.dayWidth,
                      background: bg,
                      borderRight: "1px solid var(--border-subtle)",
                      ...(marked ? {
                        backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 3px, rgba(251,146,60,0.06) 3px, rgba(251,146,60,0.06) 6px)",
                      } : {}),
                    }}
                  />
                );
              })}
            </div>

            {/* Drag target highlight */}
            {isDragTarget && (
              <div
                className="absolute inset-0 z-[2] pointer-events-none ring-2 ring-inset ring-blue-400 rounded-sm"
                style={{ background: "var(--drag-target-bg)" }}
              />
            )}

            {/* Shift+drag range ghost */}
            {shiftDrag && shiftDrag.employeeId === emp.id && (() => {
              const s = shiftDrag.startDate <= shiftDrag.endDate ? shiftDrag.startDate : shiftDrag.endDate;
              const eDate = shiftDrag.startDate <= shiftDrag.endDate ? shiftDrag.endDate : shiftDrag.startDate;
              const dayPx = (config.viewMode === "day" || config.viewMode === "hour") ? config.dayWidth : config.dayWidth / 7;
              const left = dateToX(s, config);
              const right = dateToX(eDate, config) + dayPx;
              const nDays = Math.round((eDate.getTime() - s.getTime()) / 86400000) + 1;
              return (
                <div
                  className="absolute top-1 bottom-1 z-[3] pointer-events-none rounded-md border-2 border-dashed border-violet-500 bg-violet-200/40 flex items-center justify-center"
                  style={{ left, width: right - left }}
                >
                  <span
                    className="text-[11px] font-semibold text-violet-800 px-1.5 py-0.5 rounded shadow-sm"
                    style={{ background: "var(--bg-elevated)" }}
                  >
                    {nDays} hari — lepas untuk izin
                  </span>
                </div>
              );
            })()}

            {/* Today line */}
            {(() => {
              const todayX = dateToX(new Date(), config);
              if (todayX >= 0) {
                return <div className="absolute top-0 bottom-0 w-px bg-blue-400 pointer-events-none z-10" style={{ left: todayX }} />;
              }
            })()}

            {empLeaves.map((leave) => (
              <LeaveOverlay
                key={leave.id}
                leave={leave}
                config={config}
                rowHeight={rowHeights[i]}
                onClick={onLeaveClick}
                onResize={onLeaveResize}
              />
            ))}

            {empAssignments.map((assignment) => {
              // getBarGeometry meng-clamp endpoint weekend saat excludeWeekends
              // ON supaya width tidak overshoot & bar tidak menumpuk.
              const geo = getBarGeometry(new Date(assignment.startDate), new Date(assignment.endDate), config);
              if (!geo.visible) return null; // assignment seluruhnya di weekend
              const startX = geo.x;
              const barWidth = geo.width;
              const lane = empLayout.lanes.get(assignment.id) ?? 0;
              const barY = computeBarY(lane, empLayout.laneCount, rowHeights[i]);
              const aStart = startOfDay(new Date(assignment.startDate)).getTime();
              const aEnd = startOfDay(new Date(assignment.endDate)).getTime();
              const intersectingLeaves = empLeaves.filter((l) => {
                const t = startOfDay(new Date(l.date)).getTime();
                return t >= aStart && t <= aEnd;
              });
              return (
                <GanttBar
                  key={assignment.id}
                  assignment={assignment}
                  x={startX}
                  y={barY}
                  width={Math.max(barWidth, 20)}
                  color={getBarColor(assignment)}
                  label={getBarLabel(assignment)}
                  config={config}
                  hasConflict={conflictIds.has(assignment.id)}
                  intersectingLeaves={intersectingLeaves}
                  rowLayouts={rowLayouts}
                  gridContainerRef={gridContainerRef}
                  onUpdate={onBarUpdate}
                  onDragOverEmployee={onDragOverEmployee}
                  onClick={onBarClick}
                  onContextMenu={handleBarContextMenu}
                />
              );
            })}
          </div>
        );
      })}

      {paddingBottom > 0 && <div style={{ height: paddingBottom }} />}
    </div>
  );
}
