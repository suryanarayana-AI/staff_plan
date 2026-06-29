"use client";

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import GanttToolbar from "./GanttToolbar";
import GanttHeader from "./GanttHeader";
import GanttSidebar from "./GanttSidebar";
import GanttGrid from "./GanttGrid";
import AssignmentModal from "./AssignmentModal";
import LeaveModal from "./LeaveModal";
import LeaveHeatmapDrawer from "./LeaveHeatmapDrawer";
import GanttContextMenu, { type ContextMenuItem } from "./GanttContextMenu";
import StaffingSlideOver, { STAFFING_PANEL_WIDTH } from "@/components/auftraege/StaffingSlideOver";
import ToastContainer from "./Toast";
import { useToast } from "@/hooks/useToast";
import { useUndoRedo } from "@/hooks/useUndoRedo";
import type { Employee, Project, AssignmentWithRelations, ViewMode, GanttConfig, LeaveWithEmployee, LeaveType, LeaveStatus } from "@/types";
import {
  getDefaultConfig, getTotalWidth, SIDEBAR_WIDTH, getRowHeight, getHeaderHeight,
  navigatePeriod, navigateToToday, getTodayScrollX, detectConflicts,
  computeLaneLayout,
  dateToX, xToDate,
  pxPerDayFromConfig, modeForPxPerDay, dayWidthFromPxPerDay, clampPxPerDay,
  MIN_PX_PER_DAY, MAX_PX_PER_DAY, ZOOM_FACTOR,
  LEAVE_PRESETS, WORK_DAY_START_MIN, WORK_DAY_END_MIN,
} from "@/lib/gantt-utils";
import { startOfWeek, addDays, format } from "date-fns";

// Wheel-to-zoom sensitivity: factor = exp(-deltaY * WHEEL_ZOOM_SENSITIVITY).
// 0.002 gives ~2% zoom per trackpad tick (deltaY≈10) and ~20% per mouse-wheel
// click (deltaY≈100) — matches Figma / VS Code feel.
const WHEEL_ZOOM_SENSITIVITY = 0.002;

// --- API path constants ---
const API_ASSIGNMENTS = "/api/assignments";
const API_LEAVES = "/api/leaves";
const assignmentUrl = (id: string) => `${API_ASSIGNMENTS}/${id}`;
const leaveUrl = (id: string) => `${API_LEAVES}/${id}`;

function projectDisplayName(project: Project): string {
  return project.planningLabel || [project.coordinator, project.code, project.name].filter(Boolean).join(" - ");
}

type Props = {
  employees: Employee[];
  projects: Project[];
  assignments: AssignmentWithRelations[];
  leaves: LeaveWithEmployee[];
  onAssignmentsChange: (a: AssignmentWithRelations[]) => void;
  onLeavesChange: (l: LeaveWithEmployee[]) => void;
};

/**
 * Compute max overlap per employee using a sweep-line algorithm — O(n log n)
 * instead of the previous O(n²) brute-force approach.
 */
// computeOverlapCounts DIHAPUS — digantikan computeLaneLayout (lib/gantt-utils)
// yang jadi satu sumber kebenaran untuk lane + tinggi baris. Mencegah bug
// "menumpuk random" akibat dua algoritma overlap yang dulu beda definisi.

export default function GanttChart({ employees, projects, assignments, leaves, onAssignmentsChange, onLeavesChange }: Props) {
  // Default saat load/refresh: mode "day", weekend TETAP TAMPIL (konvensi
  // profesional) dengan arsiran abu-abu netral tipis sebagai penanda hari
  // non-kerja. "Mark weekends" (highlight kuat opsional) default OFF.
  const [viewMode, setViewMode] = useState<ViewMode>("day");
  const [config, setConfig] = useState<GanttConfig>(() => ({
    ...getDefaultConfig("day"),
    excludeWeekends: false,
    markWeekends: false,
  }));
  const [markWeekends, setMarkWeekends] = useState(false);
  const [excludeWeekends, setExcludeWeekends] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [staffingTarget, setStaffingTarget] = useState<{ auftragId: string; title: string } | null>(null);
  // Map auftragId → status staffing ("DRAFT"|"APPLIED"); absen = belum di-staffing.
  // Untuk launcher "Plan Tim": default list = yang perlu di-staffing + badge pending.
  const [staffingStatusByAuftrag, setStaffingStatusByAuftrag] = useState<Record<string, string>>({});
  const [editingAssignment, setEditingAssignment] = useState<AssignmentWithRelations | null>(null);
  const [prefilledEmployeeId, setPrefilledEmployeeId] = useState("");
  const [prefilledStartDate, setPrefilledStartDate] = useState<Date | null>(null);
  const [prefilledEndDate, setPrefilledEndDate] = useState<Date | null>(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [editingLeave, setEditingLeave] = useState<LeaveWithEmployee | null>(null);
  const [filterEmployeeId, setFilterEmployeeId] = useState("");
  const [filterProjectId, setFilterProjectId] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const [prefilledStartMinute, setPrefilledStartMinute] = useState<number | undefined>();
  const [prefilledEndMinute, setPrefilledEndMinute] = useState<number | undefined>();
  const [dragTargetEmployeeId, setDragTargetEmployeeId] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [heatmapEmployeeId, setHeatmapEmployeeId] = useState<string | null>(null);

  const leavesRef = useRef(leaves);
  leavesRef.current = leaves;

  const gridRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);

  // Fix #1: Ref to always hold latest assignments — prevents stale closures
  const assignmentsRef = useRef(assignments);
  assignmentsRef.current = assignments;

  // Ref to latest config for use inside rAF callbacks
  const configRef = useRef(config);
  configRef.current = config;

  // AbortController ref for in-flight fetch cancellation on unmount
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  // Muat status staffing per auftrag (untuk launcher "Plan Tim"): saat mount + tiap
  // selesai Apply (supaya project yang baru di-staffing hilang dari default list).
  const loadStaffingStatuses = useCallback(async () => {
    try {
      const r = await fetch("/api/staffing/statuses");
      if (r.ok) setStaffingStatusByAuftrag((await r.json()).statuses ?? {});
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { loadStaffingStatuses(); }, [loadStaffingStatuses]);

  const { toasts, addToast, removeToast } = useToast();
  const { current: undoAssignments, push: pushUndo, undo, redo, canUndo, canRedo } = useUndoRedo(assignments);

  // Keep undo history in sync with external assignments changes (e.g. initial load)
  const lastExternalRef = useRef(assignments);
  useEffect(() => {
    if (assignments !== lastExternalRef.current) {
      lastExternalRef.current = assignments;
    }
  }, [assignments]);

  // Fix #2: Apply undo/redo state back to parent — with guard to prevent loops
  const onAssignmentsChangeRef = useRef(onAssignmentsChange);
  onAssignmentsChangeRef.current = onAssignmentsChange;

  useEffect(() => {
    if (undoAssignments !== assignmentsRef.current) {
      onAssignmentsChangeRef.current(undoAssignments);
    }
  }, [undoAssignments]);

  // Track viewport height
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setViewportHeight(el.clientHeight));
    obs.observe(el);
    setViewportHeight(el.clientHeight);
    return () => obs.disconnect();
  }, []);

  // Filtered employees and assignments
  const filteredEmployees = useMemo(() => {
    let list = employees;
    if (filterEmployeeId) list = list.filter((e) => e.id === filterEmployeeId);
    if (filterProjectId) {
      const empIds = new Set(assignments.filter((a) => a.projectId === filterProjectId).map((a) => a.employeeId));
      list = list.filter((e) => empIds.has(e.id));
    }
    return list;
  }, [employees, filterEmployeeId, filterProjectId, assignments]);

  const filteredAssignments = useMemo(() => {
    let list = assignments;
    if (filterEmployeeId) list = list.filter((a) => a.employeeId === filterEmployeeId);
    if (filterProjectId) list = list.filter((a) => a.projectId === filterProjectId);
    return list;
  }, [assignments, filterEmployeeId, filterProjectId]);

  const assignmentsByEmployee = useMemo(() => {
    const map: Record<string, AssignmentWithRelations[]> = {};
    for (const emp of filteredEmployees) map[emp.id] = [];
    for (const a of filteredAssignments) { if (map[a.employeeId]) map[a.employeeId].push(a); }
    return map;
  }, [filteredEmployees, filteredAssignments]);

  const leavesByEmployee = useMemo(() => {
    const map: Record<string, LeaveWithEmployee[]> = {};
    for (const emp of filteredEmployees) map[emp.id] = [];
    for (const l of leaves) { if (map[l.employeeId]) map[l.employeeId].push(l); }
    return map;
  }, [filteredEmployees, leaves]);

  // ── Freie Ressourcen: jam bebas PER MINGGU untuk lane di header Gantt ──────
  // Untuk tiap minggu di rentang yang ditampilkan, hitung sel kosong (staff ×
  // hari kerja Sen–Jum) yang TIDAK punya assignment dan TIDAK sedang cuti
  // (PENDING/APPROVED), lalu × 8 jam. Lane di header menampilkannya sejajar
  // dengan kolom timeline — tak perlu bandingkan tanggal.
  const freeByWeek = useMemo(() => {
    const map: Record<string, number> = {};
    let wkMon = startOfWeek(config.startDate, { weekStartsOn: 1 });
    while (wkMon <= config.endDate) {
      const weekdayKeys = [0, 1, 2, 3, 4].map((i) => format(addDays(wkMon, i), "yyyy-MM-dd"));
      let emptyCells = 0;
      for (const emp of filteredEmployees) {
        const empAssignments = assignmentsByEmployee[emp.id] || [];
        const empLeaves = leavesByEmployee[emp.id] || [];
        for (const dKey of weekdayKeys) {
          const busy =
            empAssignments.some((a) => a.startDate.slice(0, 10) <= dKey && dKey <= a.endDate.slice(0, 10)) ||
            empLeaves.some((l) => l.status !== "REJECTED" && l.date.slice(0, 10) === dKey);
          if (!busy) emptyCells += 1;
        }
      }
      map[format(wkMon, "yyyy-MM-dd")] = emptyCells * 8;
      wkMon = addDays(wkMon, 7);
    }
    return map;
  }, [filteredEmployees, assignmentsByEmployee, leavesByEmployee, config.startDate, config.endDate]);

  // Layout engine TUNGGAL: lane per assignment + jumlah lane, dihitung SEKALI
  // per employee. Dipakai untuk tinggi baris DAN posisi Y bar (lihat GanttGrid)
  // — menghilangkan bug "menumpuk random" akibat dua algoritma yang dulu beda.
  const laneLayoutByEmployee = useMemo(() => {
    const map: Record<string, { lanes: Map<string, number>; laneCount: number }> = {};
    for (const emp of filteredEmployees) {
      map[emp.id] = computeLaneLayout(assignmentsByEmployee[emp.id] || []);
    }
    return map;
  }, [filteredEmployees, assignmentsByEmployee]);

  const rowHeights = useMemo(() =>
    filteredEmployees.map((emp) => getRowHeight(laneLayoutByEmployee[emp.id]?.laneCount || 1)),
    [filteredEmployees, laneLayoutByEmployee]
  );

  const conflictIds = useMemo(() => detectConflicts(assignments), [assignments]);

  const totalWidth = getTotalWidth(config);

  // --- Scroll sync ---
  const handleGridScroll = useCallback(() => {
    const el = gridRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    if (sidebarRef.current) sidebarRef.current.scrollTop = el.scrollTop;
  }, []);

  // --- Navigation ---
  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    setConfig((prev) => ({
      ...getDefaultConfig(mode),
      markWeekends: prev.markWeekends,
      excludeWeekends: mode === "day" ? prev.excludeWeekends : false,
    }));
  }, []);

  const handleMarkWeekendsChange = useCallback((v: boolean) => {
    setMarkWeekends(v);
    setConfig((c) => ({ ...c, markWeekends: v }));
  }, []);

  const handleExcludeWeekendsChange = useCallback((v: boolean) => {
    setExcludeWeekends(v);
    setConfig((c) => ({ ...c, excludeWeekends: v }));
  }, []);

  const handlePrev = useCallback(() => setConfig((c) => navigatePeriod(c, "prev")), []);
  const handleNext = useCallback(() => setConfig((c) => navigatePeriod(c, "next")), []);

  // Fix #6: Use functional setConfig to get the *new* config, then scroll based on it
  const handleToday = useCallback(() => {
    setConfig((prev) => {
      const next = navigateToToday(prev);
      // Schedule scroll with the freshly computed config
      requestAnimationFrame(() => {
        if (gridRef.current) gridRef.current.scrollLeft = getTodayScrollX(next);
      });
      return next;
    });
  }, []);

  // --- Continuous zoom (Option C — Hybrid) ---
  // Canvas scales on a continuous px-per-day axis; view mode auto-derives
  // from zoom scale via thresholds so headers stay sane. The visible date
  // range is preserved across zoom (unlike clicking toggle buttons, which
  // go through handleViewModeChange and reset to default range).
  // If anchorClientX is provided, the date under the cursor stays under
  // the cursor after the zoom (smooth, Figma-like feel).
  const applyPxPerDay = useCallback((targetPxPerDay: number, anchorClientX?: number) => {
    const grid = gridRef.current;
    if (!grid) return;
    const currentConfig = configRef.current;
    const clamped = clampPxPerDay(targetPxPerDay);
    const currentPxPerDay = pxPerDayFromConfig(currentConfig);
    // No-op if change is imperceptible (avoids spurious rerenders at limits)
    if (Math.abs(clamped - currentPxPerDay) < 0.05) return;

    const newMode = modeForPxPerDay(clamped);
    const newDayWidth = dayWidthFromPxPerDay(clamped, newMode);

    // Capture the calendar date currently sitting under the anchor point
    const rect = grid.getBoundingClientRect();
    const anchorViewportX = anchorClientX !== undefined
      ? Math.max(0, Math.min(grid.clientWidth, anchorClientX - rect.left))
      : grid.clientWidth / 2;
    const anchorGridX = anchorViewportX + grid.scrollLeft;
    const anchorDate = xToDate(anchorGridX, currentConfig);

    const newConfig: GanttConfig = {
      ...currentConfig,
      viewMode: newMode,
      dayWidth: newDayWidth,
      // excludeWeekends only applies to day-granular modes
      excludeWeekends:
        newMode === "day" || newMode === "hour" ? currentConfig.excludeWeekends : false,
    };

    setViewMode(newMode);
    setConfig(newConfig);

    // After React commits the new dimensions, restore the anchor date to the
    // same viewport X so zoom feels pinned-to-cursor.
    requestAnimationFrame(() => {
      if (!gridRef.current) return;
      const newX = dateToX(anchorDate, newConfig);
      gridRef.current.scrollLeft = Math.max(0, newX - anchorViewportX);
    });
  }, []);

  // Multiplicative zoom. direction +1 = zoom in (more px/day); -1 = zoom out.
  const zoomBy = useCallback((factor: number, anchorClientX?: number) => {
    const current = pxPerDayFromConfig(configRef.current);
    applyPxPerDay(current * factor, anchorClientX);
  }, [applyPxPerDay]);

  // Wheel: Ctrl/Cmd + wheel → continuous zoom. rAF-throttled so trackpad
  // momentum events coalesce into one zoom update per frame (smooth, not
  // choppy). Non-passive so we can preventDefault the browser zoom.
  // Also handles Mac trackpad pinch (which fires wheel with ctrlKey=true).
  const pendingDeltaRef = useRef(0);
  const pendingAnchorRef = useRef<number | undefined>(undefined);
  const zoomRafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      pendingDeltaRef.current += e.deltaY;
      pendingAnchorRef.current = e.clientX;
      if (zoomRafRef.current != null) return;
      zoomRafRef.current = requestAnimationFrame(() => {
        zoomRafRef.current = null;
        const delta = pendingDeltaRef.current;
        const anchor = pendingAnchorRef.current;
        pendingDeltaRef.current = 0;
        if (delta === 0) return;
        // Exponential mapping: negative delta (wheel up / pinch out) = zoom in
        const factor = Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY);
        zoomBy(factor, anchor);
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (zoomRafRef.current != null) cancelAnimationFrame(zoomRafRef.current);
    };
  }, [zoomBy]);

  // Keyboard shortcuts: Ctrl/Cmd +/-/0. Skip when typing in a form.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        zoomBy(ZOOM_FACTOR);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomBy(1 / ZOOM_FACTOR);
      } else if (e.key === "0") {
        e.preventDefault();
        // Reset: snap back to Week preset AND restore default visible range
        handleViewModeChange("week");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomBy, handleViewModeChange]);

  // Current zoom state derived from config — drives toolbar zoom-in/out enabling
  const currentPxPerDay = pxPerDayFromConfig(config);
  const canZoomIn = currentPxPerDay < MAX_PX_PER_DAY - 0.1;
  const canZoomOut = currentPxPerDay > MIN_PX_PER_DAY + 0.1;

  // --- Helper: create an AbortController for a fetch, cancel previous ---
  const makeFetchSignal = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller.signal;
  }, []);

  // --- Bar update (drag/resize) with undo + error handling ---
  // Fix #1 continued: read from assignmentsRef so closure is never stale
  // Fix #4: log errors properly
  // Fix #7: AbortController support
  const handleBarUpdate = useCallback(async (
    assignmentId: string, newStart: Date, newEnd: Date, newEmployeeId?: string
  ) => {
    const current = assignmentsRef.current;
    const payload = {
      startDate: newStart.toISOString(),
      endDate: newEnd.toISOString(),
      ...(newEmployeeId ? { employeeId: newEmployeeId } : {}),
    };
    const next = current.map((a) =>
      a.id === assignmentId ? { ...a, ...payload } : a
    );
    pushUndo(next);

    const signal = makeFetchSignal();

    try {
      const res = await fetch(assignmentUrl(assignmentId), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      });
      if (!res.ok) throw new Error(`Server responded with ${res.status}`);
    } catch (err) {
      if ((err as Error).name === "AbortError") return; // cancelled, no rollback
      console.error("[GanttChart] handleBarUpdate failed:", err);
      pushUndo(current);
      addToast("error", "Failed to save change. Please try again.");
    }
  }, [pushUndo, addToast, makeFetchSignal]);

  // --- Bar click ---
  const handleBarClick = useCallback((assignment: AssignmentWithRelations) => {
    setEditingAssignment(assignment);
    setPrefilledEmployeeId("");
    setPrefilledStartDate(null);
    setModalOpen(true);
  }, []);

  // --- Empty cell click ---
  const handleEmptyClick = useCallback((employeeId: string, date: Date) => {
    setEditingAssignment(null);
    setPrefilledEmployeeId(employeeId);
    setPrefilledStartDate(date);
    setModalOpen(true);
  }, []);

  // --- Modal save ---
  const handleModalSave = useCallback(async (data: {
    employeeId: string; projectId: string | null; type: string;
    startDate: string; endDate: string; notes: string;
  }) => {
    const signal = makeFetchSignal();

    try {
      if (editingAssignment) {
        const res = await fetch(assignmentUrl(editingAssignment.id), {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data), signal,
        });
        if (!res.ok) throw new Error(`Server responded with ${res.status}`);
        const updated = await res.json();
        const next = assignmentsRef.current.map((a) => (a.id === updated.id ? updated : a));
        pushUndo(next);
        addToast("success", "Assignment updated.");
      } else {
        const res = await fetch(API_ASSIGNMENTS, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data), signal,
        });
        if (!res.ok) throw new Error(`Server responded with ${res.status}`);
        const created = await res.json();
        const next = [...assignmentsRef.current, created];
        pushUndo(next);
        addToast("success", "Assignment created.");
      }
      setModalOpen(false);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      console.error("[GanttChart] handleModalSave failed:", err);
      addToast("error", "Failed to save assignment.");
    }
  }, [editingAssignment, pushUndo, addToast, makeFetchSignal]);

  // --- Leave handlers ---
  const handleLeaveClick = useCallback((leave: LeaveWithEmployee) => {
    setEditingLeave(leave);
    setPrefilledEmployeeId("");
    setPrefilledStartDate(null);
    setPrefilledStartMinute(undefined);
    setPrefilledEndMinute(undefined);
    setLeaveModalOpen(true);
  }, []);

  const handleLeaveSave = useCallback(async (data: {
    employeeId: string; startDate: string; endDate: string;
    startMinute: number; endMinute: number; leaveType: LeaveType;
    status: LeaveStatus; reason: string;
  }) => {
    const signal = makeFetchSignal();
    try {
      if (editingLeave) {
        const res = await fetch(leaveUrl(editingLeave.id), {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            startMinute: data.startMinute,
            endMinute: data.endMinute,
            leaveType: data.leaveType,
            status: data.status,
            reason: data.reason,
            employeeId: data.employeeId,
          }),
          signal,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Server ${res.status}`);
        }
        const updated = await res.json();
        onLeavesChange(leavesRef.current.map((l) => (l.id === updated.id ? updated : l)));
        addToast("success", "Izin diperbarui.");
      } else {
        const res = await fetch(API_LEAVES, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data), signal,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Server ${res.status}`);
        }
        const created = await res.json();
        const arr = Array.isArray(created) ? created : [created];
        onLeavesChange([...leavesRef.current, ...arr]);
        addToast("success", arr.length > 1 ? `${arr.length} izin dibuat.` : "Izin dibuat.");
      }
      setLeaveModalOpen(false);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      console.error("[GanttChart] handleLeaveSave failed:", err);
      addToast("error", (err as Error).message || "Gagal menyimpan izin.");
      throw err; // re-throw so modal can show submitError
    }
  }, [editingLeave, onLeavesChange, addToast, makeFetchSignal]);

  // --- Drag-to-resize leave from gantt ---
  const handleLeaveResize = useCallback(async (
    id: string, startMinute: number, endMinute: number,
  ) => {
    const prev = leavesRef.current;
    const current = prev.find((l) => l.id === id);
    if (!current) return;
    // Optimistic update
    const next = prev.map((l) => (l.id === id ? { ...l, startMinute, endMinute } : l));
    onLeavesChange(next);

    const signal = makeFetchSignal();
    try {
      const res = await fetch(leaveUrl(id), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startMinute, endMinute }),
        signal,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Server ${res.status}`);
      }
      const updated = await res.json();
      onLeavesChange(leavesRef.current.map((l) => (l.id === updated.id ? updated : l)));
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      console.error("[GanttChart] handleLeaveResize failed:", err);
      // Roll back
      onLeavesChange(prev);
      addToast("error", (err as Error).message || "Gagal mengubah jam izin.");
    }
  }, [onLeavesChange, addToast, makeFetchSignal]);

  const handleLeaveDelete = useCallback(async (id: string) => {
    const signal = makeFetchSignal();
    try {
      const res = await fetch(leaveUrl(id), { method: "DELETE", signal });
      if (!res.ok) throw new Error(`Server ${res.status}`);
      onLeavesChange(leavesRef.current.filter((l) => l.id !== id));
      addToast("success", "Izin dihapus.");
      setLeaveModalOpen(false);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      console.error("[GanttChart] handleLeaveDelete failed:", err);
      addToast("error", "Gagal menghapus izin.");
    }
  }, [onLeavesChange, addToast, makeFetchSignal]);

  // --- Open Leave modal prefilled from context menu ---
  const openLeaveFromCtx = useCallback((
    employeeId: string,
    date: Date,
    preset: "FULL" | "AM" | "PM" | "CUSTOM",
  ) => {
    setEditingLeave(null);
    setPrefilledEmployeeId(employeeId);
    setPrefilledStartDate(date);
    setPrefilledEndDate(null);
    if (preset === "CUSTOM") {
      setPrefilledStartMinute(WORK_DAY_START_MIN);
      setPrefilledEndMinute(WORK_DAY_END_MIN);
    } else {
      const p = LEAVE_PRESETS[preset];
      setPrefilledStartMinute(p.startMin);
      setPrefilledEndMinute(p.endMin);
    }
    setLeaveModalOpen(true);
  }, []);

  // Shift+drag across cells → open the leave modal with date range prefilled.
  // Always full-day (WORK_DAY_START–WORK_DAY_END) since that's the only shape
  // supported for multi-day ranges by the server.
  const handleShiftRangeLeave = useCallback((
    employeeId: string, startDate: Date, endDate: Date,
  ) => {
    setEditingLeave(null);
    setPrefilledEmployeeId(employeeId);
    setPrefilledStartDate(startDate);
    setPrefilledEndDate(endDate);
    setPrefilledStartMinute(WORK_DAY_START_MIN);
    setPrefilledEndMinute(WORK_DAY_END_MIN);
    setLeaveModalOpen(true);
  }, []);

  const buildLeaveMenuItems = useCallback((
    employeeId: string,
    date: Date,
    headerLabel: string,
    barExtra?: { assignment: AssignmentWithRelations; staffing?: { auftragId: string; title: string } },
  ): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      { type: "header", label: headerLabel },
      {
        type: "item",
        label: "Tambah Izin — Full Day",
        hint: "08:00–17:00",
        variant: "primary",
        icon: <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>,
        onSelect: () => openLeaveFromCtx(employeeId, date, "FULL"),
      },
      {
        type: "item",
        label: "Setengah Hari Pagi",
        hint: "08:00–12:00",
        onSelect: () => openLeaveFromCtx(employeeId, date, "AM"),
      },
      {
        type: "item",
        label: "Setengah Hari Sore",
        hint: "13:00–17:00",
        onSelect: () => openLeaveFromCtx(employeeId, date, "PM"),
      },
      {
        type: "item",
        label: "Custom jam…",
        hint: "Pilih",
        onSelect: () => openLeaveFromCtx(employeeId, date, "CUSTOM"),
      },
    ];
    if (barExtra) {
      items.push(
        { type: "divider" },
        {
          type: "item",
          label: "Edit Assignment",
          icon: <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" /></svg>,
          onSelect: () => {
            setEditingAssignment(barExtra.assignment);
            setPrefilledEmployeeId("");
            setPrefilledStartDate(null);
            setModalOpen(true);
          },
        },
      );
      // Plan Tim langsung dari bar project — pilih project dengan klik bar-nya,
      // tanpa dropdown. Hanya untuk bar yang punya project ber-auftragId.
      if (barExtra.staffing) {
        const s = barExtra.staffing;
        items.push({
          type: "item",
          label: "Plan Tim & Distribusi Kolom",
          icon: <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}><path strokeLinecap="round" strokeLinejoin="round" d="M4 19v-2a3 3 0 013-3M20 19v-2a3 3 0 00-3-3M9 9a3 3 0 106 0 3 3 0 00-6 0z" /></svg>,
          onSelect: () => setStaffingTarget({ auftragId: s.auftragId, title: s.title }),
        });
      }
    }
    return items;
  }, [openLeaveFromCtx]);

  const handleCellContextMenu = useCallback((
    e: React.MouseEvent, employeeId: string, date: Date,
  ) => {
    const emp = employees.find((x) => x.id === employeeId);
    const header = emp ? `${emp.name} — ${date.toLocaleDateString("id-ID", { day: "2-digit", month: "short" })}` : "Aksi";
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      items: buildLeaveMenuItems(employeeId, date, header),
    });
  }, [employees, buildLeaveMenuItems]);

  const handleBarContextMenu = useCallback((
    e: React.MouseEvent, a: AssignmentWithRelations, date: Date,
  ) => {
    const emp = employees.find((x) => x.id === a.employeeId);
    const project = a.projectId ? projects.find((p) => p.id === a.projectId) ?? a.project : a.project;
    const projectLabel = project ? projectDisplayName(project) : a.type;
    const header = emp
      ? `${emp.name} • ${projectLabel} — ${date.toLocaleDateString("id-ID", { day: "2-digit", month: "short" })}`
      : projectLabel;
    const staffing = project?.auftragId
      ? { auftragId: project.auftragId, title: projectLabel }
      : undefined;
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      items: buildLeaveMenuItems(a.employeeId, date, header, { assignment: a, staffing }),
    });
  }, [employees, projects, buildLeaveMenuItems]);

  // --- Delete ---
  const handleDelete = useCallback(async (id: string) => {
    const signal = makeFetchSignal();

    try {
      const res = await fetch(assignmentUrl(id), { method: "DELETE", signal });
      if (!res.ok) throw new Error(`Server responded with ${res.status}`);
      const next = assignmentsRef.current.filter((a) => a.id !== id);
      pushUndo(next);
      addToast("success", "Assignment deleted.");
      setModalOpen(false);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      console.error("[GanttChart] handleDelete failed:", err);
      addToast("error", "Failed to delete assignment.");
    }
  }, [pushUndo, addToast, makeFetchSignal]);

  // --- Generate ganttbar otomatis dari auftrag On Process ---
  const handleGenerateFromOnProcess = useCallback(async () => {
    try {
      const res = await fetch("/api/planning/generate-from-onprocess", { method: "POST" });
      if (!res.ok) throw new Error(`Server responded with ${res.status}`);
      const r = await res.json();
      // Refetch assignment terbaru lalu jadikan state (lewat undo stack).
      const fresh = await fetch(API_ASSIGNMENTS).then((x) => x.json());
      pushUndo(fresh);
      const parts = [`${r.created} dibuat`, `${r.updated} diperbarui`];
      if (r.skipped?.length) parts.push(`${r.skipped.length} dilewati`);
      addToast("success", `On Process → Planning: ${parts.join(", ")}.`);
      if (r.skipped?.length) {
        console.warn("[GanttChart] On Process dilewati:", r.skipped);
      }
    } catch (err) {
      console.error("[GanttChart] handleGenerateFromOnProcess failed:", err);
      addToast("error", "Gagal generate dari On Process.");
    }
  }, [pushUndo, addToast]);

  return (
    <div
      className="gantt-panel flex h-full flex-col"
      style={{ marginRight: staffingTarget ? STAFFING_PANEL_WIDTH : 0, transition: "margin-right 0.2s ease" }}
    >
      <GanttToolbar
        viewMode={viewMode} config={config} onViewModeChange={handleViewModeChange}
        onZoomIn={() => zoomBy(ZOOM_FACTOR)}
        onZoomOut={() => zoomBy(1 / ZOOM_FACTOR)}
        canZoomIn={canZoomIn}
        canZoomOut={canZoomOut}
        onAddAssignment={() => { setEditingAssignment(null); setPrefilledEmployeeId(""); setPrefilledStartDate(null); setModalOpen(true); }}
        onAddLeave={() => { setEditingLeave(null); setPrefilledEmployeeId(""); setPrefilledStartDate(null); setPrefilledStartMinute(undefined); setPrefilledEndMinute(undefined); setLeaveModalOpen(true); }}
        onGenerateFromOnProcess={handleGenerateFromOnProcess}
        onPrev={handlePrev} onNext={handleNext} onToday={handleToday}
        canUndo={canUndo} canRedo={canRedo} onUndo={undo} onRedo={redo}
        filterEmployeeId={filterEmployeeId} filterProjectId={filterProjectId}
        onFilterEmployeeChange={setFilterEmployeeId} onFilterProjectChange={setFilterProjectId}
        employees={employees} projects={projects}
        onPlanStaffing={(auftragId, title) => setStaffingTarget({ auftragId, title })}
        staffingStatusByAuftrag={staffingStatusByAuftrag}
        onRefreshStaffingStatuses={loadStaffingStatuses}
        markWeekends={markWeekends} excludeWeekends={excludeWeekends}
        onMarkWeekendsChange={handleMarkWeekendsChange} onExcludeWeekendsChange={handleExcludeWeekendsChange}
      />

      <div className="flex flex-1 overflow-hidden" style={{ borderTop: "1px solid var(--border)" }}>
        {/* Sidebar — scroll synced, not scrollable by user */}
        <div
          ref={sidebarRef}
          className="overflow-hidden"
          style={{ width: SIDEBAR_WIDTH, minWidth: SIDEBAR_WIDTH, borderRight: "1px solid var(--border)", background: "var(--bg-sidebar)" }}
        >
          <GanttSidebar
            employees={filteredEmployees}
            leaves={leaves}
            rowHeights={rowHeights}
            headerHeight={getHeaderHeight(viewMode)}
            scrollTop={scrollTop}
            viewportHeight={viewportHeight}
            onOpenHeatmap={setHeatmapEmployeeId}
          />
        </div>

        {/* Grid */}
        <div
          ref={gridRef}
          className="gantt-grid flex-1 overflow-auto"
          onScroll={handleGridScroll}
        >
          <div style={{ width: totalWidth, minWidth: "100%" }}>
            <GanttHeader config={config} freeByWeek={freeByWeek} />
            <GanttGrid
              employees={filteredEmployees}
              projects={projects}
              assignmentsByEmployee={assignmentsByEmployee}
              laneLayoutByEmployee={laneLayoutByEmployee}
              leavesByEmployee={leavesByEmployee}
              config={config}
              rowHeights={rowHeights}
              conflictIds={conflictIds}
              dragTargetEmployeeId={dragTargetEmployeeId}
              scrollTop={scrollTop}
              viewportHeight={viewportHeight}
              gridContainerRef={gridRef}
              onBarUpdate={handleBarUpdate}
              onBarClick={handleBarClick}
              onEmptyClick={handleEmptyClick}
              onDragOverEmployee={setDragTargetEmployeeId}
              onLeaveClick={handleLeaveClick}
              onLeaveResize={handleLeaveResize}
              onCellContextMenu={handleCellContextMenu}
              onBarContextMenu={handleBarContextMenu}
              onShiftRangeLeave={handleShiftRangeLeave}
            />
          </div>
        </div>
      </div>

      {staffingTarget && (
        <StaffingSlideOver
          auftragId={staffingTarget.auftragId}
          title={staffingTarget.title}
          onClose={() => setStaffingTarget(null)}
          onApplied={async () => {
            // Refresh assignment di Gantt supaya bar staffing langsung muncul
            // (tak perlu pindah halaman) + refresh status agar project ini hilang
            // dari default "perlu di-staffing".
            try {
              const r = await fetch(API_ASSIGNMENTS);
              if (r.ok) onAssignmentsChange(await r.json());
            } catch { /* ignore */ }
            loadStaffingStatuses();
          }}
        />
      )}

      {modalOpen && (
        <AssignmentModal
          assignment={editingAssignment}
          employees={employees}
          projects={projects}
          prefilledEmployeeId={prefilledEmployeeId}
          prefilledStartDate={prefilledStartDate}
          onSave={handleModalSave}
          onDelete={editingAssignment ? handleDelete : undefined}
          onClose={() => setModalOpen(false)}
        />
      )}

      {leaveModalOpen && (
        <LeaveModal
          leave={editingLeave}
          employees={employees}
          allLeaves={leaves}
          prefilledEmployeeId={prefilledEmployeeId}
          prefilledDate={prefilledStartDate}
          prefilledEndDate={prefilledEndDate}
          prefilledStartMinute={prefilledStartMinute}
          prefilledEndMinute={prefilledEndMinute}
          onSave={handleLeaveSave}
          onDelete={editingLeave ? handleLeaveDelete : undefined}
          onAttachmentChange={(updated) => {
            onLeavesChange(leavesRef.current.map((l) => (l.id === updated.id ? updated : l)));
          }}
          onClose={() => {
            setLeaveModalOpen(false);
            setPrefilledStartMinute(undefined);
            setPrefilledEndMinute(undefined);
            setPrefilledEndDate(null);
          }}
        />
      )}

      {ctxMenu && (
        <GanttContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {heatmapEmployeeId && (() => {
        const emp = employees.find((e) => e.id === heatmapEmployeeId);
        if (!emp) return null;
        return (
          <LeaveHeatmapDrawer
            employee={emp}
            leaves={leaves}
            onClose={() => setHeatmapEmployeeId(null)}
          />
        );
      })()}

      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </div>
  );
}
