"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import type { Employee, Skill, EmployeeSkillRating } from "@/types";
import EmployeeSidebar from "@/components/matrix/EmployeeSidebar";
import RadarChart from "@/components/matrix/RadarChart";
import ConfirmDialog from "@/components/ConfirmDialog";
import InputPointPanel, { type BulkPointResult } from "@/components/specifications/InputPointPanel";
import SpecialistPointSearch from "@/components/specifications/SpecialistPointSearch";
import {
  type CellKey, type ViewMode, type DirtyEntry, type FlatCol, type SortConfig, type GroupDef,
  TAB_GROUPS, RATING_COLORS, LABEL_COLORS,
  getCellValue, parseInputValue, cycleRating, computeGroupCoverage,
  getEmployeeSkillsForRadar, getEmployeeSkillsByCols,
} from "@/lib/matrix-utils";
import {
  getStaffDisplayNumber,
  isStaffInSection,
  STAFF_SECTION_TABS,
  type StaffSectionId,
} from "@/lib/staffOrder";

type SidePanelMode = "skill-filter" | null;
type DeletePointTarget = {
  employeeId: string;
  employeeName: string;
  skillId: string;
  skillName: string;
  skillLabel: string;
  display: string;
};
type EditHistoryStatus = {
  canUndo: boolean;
  canRedo: boolean;
};
type MatrixHistoryAction = {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
};

const MAX_EDIT_HISTORY = 50;

// ═══════════════════════════════════════════════════════════
// MAIN PAGE
// ═══════════════════════════════════════════════════════════

export default function MatrixPage() {
  const allColumnNames = useMemo(
    () => TAB_GROUPS[0].groups.flatMap((group) => group.cols.map((col) => col.skillName)),
    [],
  );

  // ─── Data state ────────────────────────────────────────
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [ratings, setRatings] = useState<Map<CellKey, EmployeeSkillRating>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // ─── UI state ──────────────────────────────────────────
  const [dirty, setDirty] = useState<Map<CellKey, DirtyEntry>>(new Map());
  const [saving, setSaving] = useState(false);
  const [activeYear, setActiveYear] = useState(new Date().getFullYear());
  const [viewMode, setViewMode] = useState<ViewMode>("heatmap");
  const [activeTab, setActiveTab] = useState(0);
  const [activeStaffSection, setActiveStaffSection] = useState<StaffSectionId>("architect");
  const [searchName, setSearchName] = useState("");
  const [editingCell, setEditingCell] = useState<CellKey | null>(null);
  const [hoverRow, setHoverRow] = useState<number>(-1);
  const [hoverCol, setHoverCol] = useState<number>(-1);
  const [sortConfig, setSortConfig] = useState<SortConfig>(null);
  const [sidebarEmployee, setSidebarEmployee] = useState<Employee | null>(null);
  const [compareEmployee, setCompareEmployee] = useState<Employee | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [columnFilterOpen, setColumnFilterOpen] = useState(false);
  const [columnSearch, setColumnSearch] = useState("");
  const [appliedColumnNames, setAppliedColumnNames] = useState<Set<string>>(() => new Set(allColumnNames));
  const [draftColumnNames, setDraftColumnNames] = useState<Set<string>>(() => new Set(allColumnNames));
  const [sidePanelMode, setSidePanelMode] = useState<SidePanelMode>(null);
  const [inputPointOpen, setInputPointOpen] = useState(false);
  const [highlightedCells, setHighlightedCells] = useState<Set<CellKey>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<DeletePointTarget | null>(null);
  const [deletingPoint, setDeletingPoint] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [editHistoryStatus, setEditHistoryStatus] = useState<EditHistoryStatus>({ canUndo: false, canRedo: false });
  const [historyPending, setHistoryPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const columnFilterButtonRef = useRef<HTMLButtonElement>(null);
  const columnFilterPanelRef = useRef<HTMLDivElement>(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editUndoStackRef = useRef<MatrixHistoryAction[]>([]);
  const editRedoStackRef = useRef<MatrixHistoryAction[]>([]);
  const dirtyRef = useRef(dirty);
  const ratingsRef = useRef(ratings);
  const isAllTab = activeTab === 0;

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    ratingsRef.current = ratings;
  }, [ratings]);

  // ─── Derived data ──────────────────────────────────────
  const skillIdMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of skills) m.set(s.name, s.id);
    return m;
  }, [skills]);

  const activeGroups = TAB_GROUPS[activeTab].groups;
  const visibleGroups = useMemo(
    () => activeGroups
      .map((group) => ({
        ...group,
        cols: group.cols.filter((col) => appliedColumnNames.has(col.skillName)),
      }))
      .filter((group) => group.cols.length > 0),
    [activeGroups, appliedColumnNames],
  );
  const activeCols: FlatCol[] = useMemo(
    () => visibleGroups.flatMap((g) => g.cols.map((c) => ({ ...c, headerBg: g.headerBg, subBg: g.subBg, group: g.group }))),
    [visibleGroups],
  );

  const filteredEmployees = useMemo(() => {
    let list = employees.filter((employee) => isStaffInSection(employee.name, activeStaffSection));
    if (searchName) list = list.filter((e) => e.name.toLowerCase().includes(searchName.toLowerCase()));
    if (sortConfig) {
      list = [...list].sort((a, b) => {
        const va = getCellValue(a.id, sortConfig.skillName, skillIdMap, ratings, dirty).rating;
        const vb = getCellValue(b.id, sortConfig.skillName, skillIdMap, ratings, dirty).rating;
        return sortConfig.direction === "asc" ? va - vb : vb - va;
      });
    }
    return list;
  }, [employees, activeStaffSection, searchName, sortConfig, skillIdMap, ratings, dirty]);

  const staffSectionCounts = useMemo(() => (
    STAFF_SECTION_TABS.reduce<Record<StaffSectionId, number>>((acc, tab) => {
      acc[tab.id] = employees.filter((employee) => isStaffInSection(employee.name, tab.id)).length;
      return acc;
    }, { architect: 0, "it-register": 0, admin: 0 })
  ), [employees]);

  const syncEditHistoryStatus = useCallback(() => {
    setEditHistoryStatus({
      canUndo: editUndoStackRef.current.length > 0,
      canRedo: editRedoStackRef.current.length > 0,
    });
  }, []);

  const clearEditHistory = useCallback(() => {
    editUndoStackRef.current = [];
    editRedoStackRef.current = [];
    syncEditHistoryStatus();
  }, [syncEditHistoryStatus]);

  const pushHistoryAction = useCallback((action: MatrixHistoryAction) => {
    const nextUndo = [...editUndoStackRef.current, action];
    editUndoStackRef.current = nextUndo.slice(-MAX_EDIT_HISTORY);
    editRedoStackRef.current = [];
    syncEditHistoryStatus();
  }, [syncEditHistoryStatus]);

  const applyDirtyState = useCallback((nextDirty: Map<CellKey, DirtyEntry>) => {
    const next = new Map(nextDirty);
    dirtyRef.current = next;
    setDirty(next);
  }, []);

  const applyRatingsState = useCallback((nextRatings: Map<CellKey, EmployeeSkillRating>) => {
    const next = new Map(nextRatings);
    ratingsRef.current = next;
    setRatings(next);
  }, []);

  const persistRatings = useCallback(async (items: EmployeeSkillRating[]) => {
    if (items.length === 0) return;
    const res = await fetch("/api/employee-skills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year: activeYear,
        items: items.map((item) => ({
          employeeId: item.employeeId,
          skillId: item.skillId,
          rating: item.rating,
          ratingLabel: item.ratingLabel,
        })),
      }),
    });
    if (!res.ok) throw new Error("Failed to restore point.");
  }, [activeYear]);

  const deleteRating = useCallback(async (employeeId: string, skillId: string) => {
    const res = await fetch("/api/employee-skills", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employeeId, skillId, year: activeYear }),
    });
    if (!res.ok) throw new Error("Failed to delete point.");
  }, [activeYear]);

  const handleUndoEdit = useCallback(async () => {
    if (historyPending) return;
    const action = editUndoStackRef.current.pop();
    if (!action) return;
    setHistoryPending(true);
    setError("");
    try {
      await action.undo();
      editRedoStackRef.current.push(action);
      setEditingCell(null);
    } catch {
      editUndoStackRef.current.push(action);
      setError("Failed to undo edit.");
    } finally {
      setHistoryPending(false);
      syncEditHistoryStatus();
    }
  }, [historyPending, syncEditHistoryStatus]);

  const handleRedoEdit = useCallback(async () => {
    if (historyPending) return;
    const action = editRedoStackRef.current.pop();
    if (!action) return;
    setHistoryPending(true);
    setError("");
    try {
      await action.redo();
      editUndoStackRef.current.push(action);
      setEditingCell(null);
    } catch {
      editRedoStackRef.current.push(action);
      setError("Failed to redo edit.");
    } finally {
      setHistoryPending(false);
      syncEditHistoryStatus();
    }
  }, [historyPending, syncEditHistoryStatus]);


  // ─── Data fetching ─────────────────────────────────────
  useEffect(() => {
    setLoading(true);
    setError("");

    Promise.all([
      fetch("/api/employees").then((r) => r.json()),

      // /ensure: pastikan semua skill kolom matrix ada di DB (auto-provision)
      // supaya tiap sel bisa diisi walau DB kosong/kurang lengkap.
      fetch("/api/skills/ensure", { method: "POST" }).then((r) => r.json()),

      fetch(`/api/employee-skills?year=${activeYear}`).then((r) => r.json()),

    ]).then(([emps, sks, rats]) => {
      setEmployees(emps.filter((e: Employee) => e.status === "ACTIVE"));
      setSkills(sks);

      const map = new Map<CellKey, EmployeeSkillRating>();
      for (const r of rats) {
        map.set(`${r.employeeId}:${r.skillId}`, r);
      }

      setRatings(map);
      setDirty(new Map());
      clearEditHistory();
      setEditingCell(null);
      setHighlightedCells(new Set());
    })
    .catch(() => setError("Failed to load."))
    .finally(() => setLoading(false));
  }, [activeYear, clearEditHistory]);

  const handleYearChange = useCallback((nextYear: number) => {
    if (dirty.size > 0 && !window.confirm("Ada perubahan yang belum disimpan. Pindah tahun akan membatalkan perubahan tersebut. Lanjutkan?")) {
      return;
    }
    setActiveYear(nextYear);
  }, [dirty.size]);


  // ─── Cell editing ──────────────────────────────────────
  const handleCellClick = useCallback((empId: string, skillName: string) => {
    const skillId = skillIdMap.get(skillName);
    if (!skillId) return;
    const val = getCellValue(empId, skillName, skillIdMap, ratings, dirty);
    const next = cycleRating(val);
    const key: CellKey = `${empId}:${skillId}`;
    const beforeDirty = new Map(dirty);
    const afterDirty = new Map(dirty);
    afterDirty.set(key, next);
    pushHistoryAction({
      label: "Edit point",
      undo: async () => applyDirtyState(beforeDirty),
      redo: async () => applyDirtyState(afterDirty),
    });
    applyDirtyState(afterDirty);
  }, [skillIdMap, ratings, dirty, pushHistoryAction, applyDirtyState]);

  const handleCellRightClick = useCallback((e: React.MouseEvent, empId: string, skillName: string) => {
    e.preventDefault();
    const skillId = skillIdMap.get(skillName);
    if (!skillId) return;
    const key: CellKey = `${empId}:${skillId}`;
    setEditingCell(key);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [skillIdMap]);

  const handleInputBlur = useCallback((empId: string, skillName: string, value: string) => {
    const skillId = skillIdMap.get(skillName);
    if (!skillId) return;
    const parsed = parseInputValue(value);
    if (parsed) {
      const key: CellKey = `${empId}:${skillId}`;
      const beforeDirty = new Map(dirty);
      const afterDirty = new Map(dirty);
      afterDirty.set(key, parsed);
      pushHistoryAction({
        label: "Edit point",
        undo: async () => applyDirtyState(beforeDirty),
        redo: async () => applyDirtyState(afterDirty),
      });
      applyDirtyState(afterDirty);
    }
    setEditingCell(null);
  }, [skillIdMap, dirty, pushHistoryAction, applyDirtyState]);

  const handleColumnSort = useCallback((skillName: string) => {
    setSortConfig((prev) => {
      if (prev?.skillName === skillName) {
        return prev.direction === "desc" ? { skillName, direction: "asc" } : null;
      }
      return { skillName, direction: "desc" };
    });
  }, []);

  const handleInputPointClick = useCallback(() => {
    setViewMode("heatmap");
    setSortConfig(null);
    setActiveTab(0);
    setSidePanelMode(null);
    setColumnFilterOpen(false);
    setInputPointOpen(true);
  }, []);

  const handleSkillFilterClick = useCallback(() => {
    setColumnFilterOpen(false);
    setSidePanelMode((mode) => mode === "skill-filter" ? null : "skill-filter");
  }, []);

  const handleColumnFilterClick = useCallback(() => {
    setSidePanelMode(null);
    setDraftColumnNames(new Set(appliedColumnNames));
    setColumnFilterOpen((open) => !open);
  }, [appliedColumnNames]);

  const handleColumnFilterApply = useCallback(() => {
    const next = new Set(draftColumnNames);
    setAppliedColumnNames(next);
    setColumnFilterOpen(false);
    setSortConfig((prev) => prev && !next.has(prev.skillName) ? null : prev);
  }, [draftColumnNames]);

  const handleColumnFilterReset = useCallback(() => {
    const next = new Set(allColumnNames);
    setDraftColumnNames(next);
    setAppliedColumnNames(next);
    setColumnSearch("");
    setColumnFilterOpen(false);
    setSortConfig(null);
  }, [allColumnNames]);

  const handlePanelClose = useCallback(() => {
    setSidePanelMode(null);
  }, []);

  const handleInputPointClose = useCallback(() => {
    setInputPointOpen(false);
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setToastMessage(""), 3000);
  }, []);

  const handleBulkPointSaved = useCallback((items: BulkPointResult[]) => {
    if (items.length === 0) return;
    const changedKeys = new Set<CellKey>();
    setRatings((prev) => {
      const next = new Map(prev);
      for (const item of items) {
        const key: CellKey = `${item.employeeId}:${item.skillId}`;
        changedKeys.add(key);
        next.set(key, {
          id: item.id ?? prev.get(key)?.id ?? "",
          employeeId: item.employeeId,
          skillId: item.skillId,
          year: item.year ?? activeYear,
          rating: item.rating,
          ratingLabel: item.ratingLabel,
        });
      }
      return next;
    });
    setDirty((prev) => {
      const next = new Map(prev);
      for (const key of changedKeys) next.delete(key);
      return next;
    });
    setHighlightedCells(changedKeys);
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = setTimeout(() => setHighlightedCells(new Set()), 2800);
    clearEditHistory();
    showToast(`${items.length} point staff berhasil disimpan.`);
  }, [activeYear, clearEditHistory, showToast]);

  const handleDeletePointRequest = useCallback((target: DeletePointTarget) => {
    setEditingCell(null);
    setDeleteTarget(target);
  }, []);

  const handleDeletePointConfirm = useCallback(async () => {
    if (!deleteTarget || deletingPoint) return;
    setDeletingPoint(true);
    setError("");
    const key: CellKey = `${deleteTarget.employeeId}:${deleteTarget.skillId}`;
    const beforeRatings = new Map(ratingsRef.current);
    const beforeDirty = new Map(dirtyRef.current);
    const deletedRating = beforeRatings.get(key) ?? null;
    const deletedDirty = beforeDirty.get(key) ?? null;
    const afterRatings = new Map(beforeRatings);
    const afterDirty = new Map(beforeDirty);
    afterRatings.delete(key);
    afterDirty.delete(key);
    try {
      await deleteRating(deleteTarget.employeeId, deleteTarget.skillId);
      applyRatingsState(afterRatings);
      applyDirtyState(afterDirty);
      setHighlightedCells((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      pushHistoryAction({
        label: "Delete point",
        undo: async () => {
          if (deletedRating) await persistRatings([deletedRating]);
          const restoredRatings = new Map(afterRatings);
          if (deletedRating) restoredRatings.set(key, deletedRating);
          applyRatingsState(restoredRatings);

          const restoredDirty = new Map(afterDirty);
          if (deletedDirty) restoredDirty.set(key, deletedDirty);
          applyDirtyState(restoredDirty);
          setHighlightedCells(new Set([key]));
        },
        redo: async () => {
          if (deletedRating) await deleteRating(deleteTarget.employeeId, deleteTarget.skillId);
          applyRatingsState(afterRatings);
          applyDirtyState(afterDirty);
          setHighlightedCells((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        },
      });
      setDeleteTarget(null);
      showToast(`Point ${deleteTarget.employeeName} berhasil dihapus.`);
    } catch {
      setError("Failed to delete point.");
    } finally {
      setDeletingPoint(false);
    }
  }, [deleteTarget, deletingPoint, deleteRating, applyRatingsState, applyDirtyState, pushHistoryAction, persistRatings, showToast]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }

      const shortcut = event.ctrlKey || event.metaKey;
      if (!shortcut) return;

      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        handleUndoEdit();
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        handleRedoEdit();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleUndoEdit, handleRedoEdit]);

  // ─── Save ──────────────────────────────────────────────
  useEffect(() => {
    if (!columnFilterOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (columnFilterButtonRef.current?.contains(target) || columnFilterPanelRef.current?.contains(target)) return;
      setColumnFilterOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [columnFilterOpen]);

  const handleSave = useCallback(async () => {
    if (dirty.size === 0 || saving) return;
    setSaving(true); setError("");
    try {
      const beforeRatings = new Map(ratingsRef.current);
      const changes = Array.from(dirty.entries()).map(([key, val]) => {
        const [employeeId, skillId] = key.split(":");
        return { key, employeeId, skillId, value: val };
      });
      const items = changes.map(({ employeeId, skillId, value }) => ({ employeeId, skillId, ...value }));
      const res = await fetch("/api/employee-skills", {
        method: "POST", 
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({   
          year: activeYear,
          items, 
        }),
      });
      if (!res.ok) throw new Error();

      const afterRatings = new Map(beforeRatings);
      const afterItems: EmployeeSkillRating[] = changes.map(({ key, employeeId, skillId, value }) => {
        const item: EmployeeSkillRating = {
          id: beforeRatings.get(key)?.id ?? "",
          employeeId,
          skillId,
          year: activeYear,
          ...value,
        };
        afterRatings.set(key, item);
        return item;
      });

      applyRatingsState(afterRatings);
      applyDirtyState(new Map());
      clearEditHistory();
      pushHistoryAction({
        label: "Save point edits",
        undo: async () => {
          const restoreItems: EmployeeSkillRating[] = [];
          const restoredRatings = new Map(afterRatings);
          for (const { key, employeeId, skillId } of changes) {
            const previous = beforeRatings.get(key);
            if (previous) {
              restoreItems.push(previous);
              restoredRatings.set(key, previous);
            } else {
              await deleteRating(employeeId, skillId);
              restoredRatings.delete(key);
            }
          }
          await persistRatings(restoreItems);
          applyRatingsState(restoredRatings);
          applyDirtyState(new Map());
        },
        redo: async () => {
          await persistRatings(afterItems);
          applyRatingsState(afterRatings);
          applyDirtyState(new Map());
        },
      });
    } catch { setError("Failed to save."); }
    finally { setSaving(false); }
  }, [dirty, saving, activeYear, applyRatingsState, applyDirtyState, clearEditHistory, pushHistoryAction, deleteRating, persistRatings]);

  // ─── Sidebar & compare ─────────────────────────────────
  const handleEmployeeClick = useCallback((emp: Employee) => {
    if (compareMode && sidebarEmployee && sidebarEmployee.id !== emp.id) {
      setCompareEmployee(emp);
    } else {
      setSidebarEmployee(emp);
      setCompareEmployee(null);
    }
  }, [compareMode, sidebarEmployee]);

  // ─── Loading / Error ───────────────────────────────────
  if (loading) return (
    <div className="flex h-full flex-col p-6">
      <h1 className="mb-4 text-xl font-bold text-primary">Employee Skills Matrix</h1>
      <div className="space-y-3">
        <div className="grid grid-cols-4 gap-3">{[...Array(4)].map((_, i) => <div key={i} className="h-20 animate-pulse rounded-lg surface-subtle" />)}</div>
        <div className="h-96 animate-pulse rounded-lg surface-subtle" />
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {/* TOOLBAR */}
      <div
        className="flex min-h-[54px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2"
        style={{ borderBottom: "1px solid var(--border)", backgroundColor: "var(--bg-sidebar)" }}
      >
        <div className="contents">
          <div className="contents">
            <div className="order-1 min-w-[260px]">
              <h1 className="text-base font-bold leading-5 text-primary">SPECIALIST LIST</h1>
              <p className="mt-0.5 text-[11px] leading-4 text-muted">
                {filteredEmployees.length}/{employees.length} employees / Specialist matrix overview / Tahun Matrix {activeYear}
              </p>
            </div>

            <div className="order-3 flex flex-1 flex-wrap items-center justify-end gap-1.5">
              {/* Matrix year switcher */}
              <div
                className="inline-flex h-8 items-center overflow-hidden rounded-md"
                style={{
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--bg-subtle)",
                }}
                title="Matrix Year"
              >
                <button
                  type="button"
                  onClick={() => handleYearChange(activeYear - 1)}
                  className="flex h-8 w-8 items-center justify-center text-xs font-semibold transition-colors"
                  style={{ color: "var(--text-secondary)" }}
                  aria-label="Previous year"
                >
                  ‹
                </button>

                <div
                  className="h-8 min-w-[92px] px-3 text-center text-[11px] font-semibold leading-8"
                  style={{
                    borderLeft: "1px solid var(--border)",
                    borderRight: "1px solid var(--border)",
                    color: "var(--text-primary)",
                    backgroundColor: "var(--bg-elevated)",
                  }}
                >
                  Tahun {activeYear}
                </div>

                <button
                  type="button"
                  onClick={() => handleYearChange(activeYear + 1)}
                  className="flex h-8 w-8 items-center justify-center text-xs font-semibold transition-colors"
                  style={{ color: "var(--text-secondary)" }}
                  aria-label="Next year"
                >
                  ›
                </button>
              </div>

              {/* View mode toggle */}
              <div className="flex h-8 overflow-hidden rounded-md" style={{ border: "1px solid var(--border)", background: "var(--bg-subtle)" }}>
                {(["heatmap", "radar", "list"] as const).map((mode) => (
                  <button key={mode} onClick={() => setViewMode(mode)}
                    className="min-w-[54px] px-2.5 text-[11px] font-medium capitalize transition-colors"
                    style={viewMode === mode
                      ? { background: "#2563eb", color: "#fff" }
                      : { color: "var(--text-secondary)" }
                    }
                    onMouseEnter={e => { if (viewMode !== mode) (e.currentTarget as HTMLButtonElement).style.color = "var(--text-primary)"; }}
                    onMouseLeave={e => { if (viewMode !== mode) (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
                  >
                    {mode === "heatmap" ? "Heatmap" : mode === "radar" ? "Radar" : "List"}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative">
                <svg className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                </svg>
                <input value={searchName} onChange={(e) => setSearchName(e.target.value)}
                  placeholder="Search employee..."
                  className="h-8 w-40 rounded-md pl-9 pr-2.5 text-xs transition-colors focus:outline-none focus:ring-1 focus:ring-blue-500 xl:w-48"
                  style={{ border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }} />
              </div>

              {/* Compare toggle */}
              <button onClick={() => { setCompareMode(!compareMode); if (compareMode) setCompareEmployee(null); }}
                className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors"
                style={compareMode
                  ? { border: "1px solid #fcd34d", background: "#fffbeb", color: "#92400e" }
                  : { border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)" }
                }
                onMouseEnter={e => { if (!compareMode) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { if (!compareMode) (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
                </svg>
                Compare
              </button>

              {/* Edit undo / redo */}
              <div className="flex h-8 overflow-hidden rounded-md" style={{ border: "1px solid var(--border)", background: "var(--bg-elevated)" }}>
                <button
                  type="button"
                  onClick={handleUndoEdit}
                  disabled={!editHistoryStatus.canUndo || historyPending}
                  className="flex h-8 w-8 items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                  style={{ color: "var(--text-secondary)" }}
                  title="Undo edit (Ctrl+Z)"
                  aria-label="Undo edit"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={handleRedoEdit}
                  disabled={!editHistoryStatus.canRedo || historyPending}
                  className="flex h-8 w-8 items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                  style={{ borderLeft: "1px solid var(--border)", color: "var(--text-secondary)" }}
                  title="Redo edit (Ctrl+Y)"
                  aria-label="Redo edit"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 15l6-6m0 0l-6-6m6 6H9a6 6 0 000 12h3" />
                  </svg>
                </button>
              </div>

              {/* Save */}
              <div className="flex h-8 items-center gap-1.5 rounded-md pl-1.5"
                style={{ border: dirty.size > 0 ? "1px solid rgba(245, 158, 11, 0.42)" : "1px solid transparent" }}>
                {dirty.size > 0 && <span className="px-1 text-[11px] font-semibold text-amber-600">{dirty.size} unsaved</span>}
                <button onClick={handleSave} disabled={dirty.size === 0 || saving}
                  className="h-8 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-40">
                  {saving ? "Saving..." : "Save All"}
                </button>
              </div>
            </div>
          </div>

          <div className="order-2 flex flex-wrap items-center gap-1.5">
            <div className="relative">
            <button
              ref={columnFilterButtonRef}
              type="button"
              onClick={handleColumnFilterClick}
              className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors"
              aria-expanded={columnFilterOpen}
              aria-haspopup="dialog"
              style={columnFilterOpen
                ? { border: "1px solid #2563eb", backgroundColor: "rgba(37, 99, 235, 0.14)", color: "#60a5fa" }
                : { border: "1px solid var(--border)", backgroundColor: "var(--bg-elevated)", color: "var(--text-secondary)" }
              }
              title="Filter specialist column"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 5.25h16.5M6.75 12h10.5M10.5 18.75h3" />
              </svg>
              Column Filter
            </button>

            {columnFilterOpen && (
              <ColumnFilterPopover
                panelRef={columnFilterPanelRef}
                groups={TAB_GROUPS[0].groups}
                search={columnSearch}
                selected={draftColumnNames}
                totalCount={allColumnNames.length}
                onSearchChange={setColumnSearch}
                onSelectedChange={setDraftColumnNames}
                onReset={handleColumnFilterReset}
                onApply={handleColumnFilterApply}
              />
            )}
          </div>

          <button
            type="button"
            onClick={handleInputPointClick}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors"
            aria-pressed={inputPointOpen}
            style={inputPointOpen
              ? { border: "1px solid #2563eb", background: "rgba(37, 99, 235, 0.14)", color: "#60a5fa" }
              : { border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)" }
            }
            onMouseEnter={e => {
              if (!inputPointOpen) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)";
            }}
            onMouseLeave={e => {
              if (!inputPointOpen) (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)";
            }}
            title="Buka panel Input Point Staff"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 7.125L16.875 4.5M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
            </svg>
            Input Point
          </button>

          <button
            type="button"
            onClick={handleSkillFilterClick}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors"
            aria-pressed={sidePanelMode === "skill-filter"}
            style={sidePanelMode === "skill-filter"
              ? { border: "1px solid #2563eb", background: "rgba(37, 99, 235, 0.14)", color: "#60a5fa" }
              : { border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)" }
            }
            onMouseEnter={e => {
              if (sidePanelMode !== "skill-filter") (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)";
            }}
            onMouseLeave={e => {
              if (sidePanelMode !== "skill-filter") (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)";
            }}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 01-.659 1.591l-5.432 5.432a2.25 2.25 0 00-.659 1.591v2.927a2.25 2.25 0 01-1.244 2.013l-2.25 1.125A.75.75 0 019.75 19.82v-5.388a2.25 2.25 0 00-.659-1.591L3.659 7.409A2.25 2.25 0 013 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0112 3z" />
            </svg>
            Skill Filter
          </button>
          </div>
        </div>
      </div>

      {error && <div className="mx-5 mt-2 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</div>}

      <div
        className="flex shrink-0 items-center gap-1 overflow-x-auto px-4 py-2"
        style={{ borderBottom: "1px solid var(--border)", backgroundColor: "var(--bg-sidebar)" }}
      >
        <div
          className="inline-flex min-w-max overflow-hidden rounded-md"
          style={{ border: "1px solid var(--border)", background: "var(--bg-subtle)" }}
        >
          {STAFF_SECTION_TABS.map((tab) => {
            const active = activeStaffSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveStaffSection(tab.id);
                  setHoverRow(-1);
                  setHoverCol(-1);
                }}
                className="flex h-8 items-center gap-2 px-3 text-[11px] font-semibold transition-colors"
                style={active
                  ? { background: "#2563eb", color: "#fff" }
                  : { color: "var(--text-secondary)" }
                }
              >
                <span>{tab.label}</span>
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] tabular-nums"
                  style={active
                    ? { background: "rgba(255, 255, 255, 0.18)", color: "#fff" }
                    : { background: "var(--bg-muted)", color: "var(--text-muted)" }
                  }
                >
                  {staffSectionCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ═══ MAIN CONTENT ═══ */}
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        <div className="min-h-0 flex-1 overflow-auto">
          {viewMode === "heatmap" && (
            <HeatmapView
              employees={filteredEmployees}
              groups={visibleGroups}
              cols={activeCols}
              skillIdMap={skillIdMap}
              ratings={ratings}
              dirty={dirty}
              editingCell={editingCell}
              hoverRow={hoverRow}
              hoverCol={hoverCol}
              sortConfig={sortConfig}
              inputRef={inputRef}
              readOnly={isAllTab}
              highlightedCells={highlightedCells}
              onCellClick={handleCellClick}
              onCellRightClick={handleCellRightClick}
              onInputBlur={handleInputBlur}
              onHoverRow={setHoverRow}
              onHoverCol={setHoverCol}
              onColumnSort={handleColumnSort}
              onEmployeeClick={handleEmployeeClick}
              onDeletePoint={handleDeletePointRequest}
            />
          )}
          {viewMode === "radar" && (
            <RadarView
              employees={filteredEmployees}
              groups={visibleGroups}
              cols={activeCols}
              isAllTab={isAllTab}
              
              skillIdMap={skillIdMap}
              ratings={ratings}
              dirty={dirty}
              onEmployeeClick={handleEmployeeClick}
            />
          )}
          {viewMode === "list" && (
            <ListView
              employees={filteredEmployees}
              groups={visibleGroups}
              cols={activeCols}
              skillIdMap={skillIdMap}
              ratings={ratings}
              dirty={dirty}
              onEmployeeClick={handleEmployeeClick}
            />
          )}
        </div>

        {sidePanelMode === "skill-filter" && (
          <aside
            className="max-h-[62vh] shrink-0 overflow-hidden xl:max-h-none xl:w-[360px] xl:border-l"
            style={{
              borderTop: "1px solid var(--border)",
              borderColor: "var(--border)",
              background: "var(--bg-sidebar)",
            }}
            >
              <div
                className="flex items-center justify-between gap-2 px-2 py-2"
                style={{ borderBottom: "1px solid var(--border)" }}
              >
                <div className="min-w-0">
                <div className="text-sm font-semibold text-primary">Skill Filter</div>
                <div className="truncate text-[11px] text-muted">Filter staff berdasarkan point.</div>
              </div>
              <button
                type="button"
                onClick={handlePanelClose}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors"
                title="Tutup panel"
                aria-label="Tutup panel"
                aria-expanded={Boolean(sidePanelMode)}
                style={{
                  border: "1px solid var(--border)",
                  color: "var(--text-secondary)",
                  background: "var(--bg-elevated)",
                }}
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                </svg>
              </button>
            </div>
            <div className="h-[calc(100%-44px)] overflow-y-auto">
              <SpecialistPointSearch skills={skills} activeYear={activeYear} />
            </div>
          </aside>
        )}
      </div>

      {inputPointOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#050814]/90 p-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="input-point-title"
        >
          <div
            className="flex h-[94vh] w-[96vw] max-w-7xl min-h-0 flex-col overflow-hidden rounded-xl shadow-2xl"
            style={{ border: "1px solid var(--border)", background: "var(--bg-sidebar)" }}
          >
            <div
              className="flex items-center justify-between gap-4 px-5 py-3"
              style={{ borderBottom: "1px solid var(--border)" }}
            >
              <div className="min-w-0">
                <h2 id="input-point-title" className="text-lg font-bold text-primary">Input Point Staff</h2>
                <p className="mt-0.5 text-xs text-muted">Input/update nilai point staff dengan preview sebelum save.</p>
              </div>
              <button
                type="button"
                onClick={handleInputPointClose}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors"
                title="Tutup Input Point"
                aria-label="Tutup Input Point"
                style={{ border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)" }}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <InputPointPanel
                activeYear={activeYear}
                groups={TAB_GROUPS[0].groups}
                employees={employees}
                skills={skills}
                skillIdMap={skillIdMap}
                ratings={ratings}
                dirty={dirty}
                onSaved={handleBulkPointSaved}
              />
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          className="fixed bottom-4 right-4 z-[80] rounded-lg px-4 py-3 text-sm font-semibold text-white shadow-lg"
          style={{ background: "#16a34a" }}
          role="status"
        >
          {toastMessage}
        </div>
      )}

      {/* ═══ SIDEBAR ═══ */}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete Point"
          message={`Hapus point ${deleteTarget.display} untuk ${deleteTarget.employeeName} pada ${deleteTarget.skillLabel}?`}
          cancelLabel="Cancel"
          confirmLabel={deletingPoint ? "Deleting..." : "Delete Point"}
          confirmVariant="danger"
          onConfirm={handleDeletePointConfirm}
          onCancel={() => {
            if (!deletingPoint) setDeleteTarget(null);
          }}
        />
      )}

      {sidebarEmployee && (
        <EmployeeSidebar
          employee={sidebarEmployee}
          groups={visibleGroups}
          cols={activeCols}
          isAllTab={isAllTab}
          skillIdMap={skillIdMap}
          ratings={ratings}
          dirty={dirty}
          compareEmployee={compareEmployee}
          onClose={() => { setSidebarEmployee(null); setCompareEmployee(null); }}
        />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// HEATMAP VIEW
// ═══════════════════════════════════════════════════════════

function ColumnFilterPopover({
  panelRef,
  groups,
  search,
  selected,
  totalCount,
  onSearchChange,
  onSelectedChange,
  onReset,
  onApply,
}: {
  panelRef: React.RefObject<HTMLDivElement | null>;
  groups: GroupDef[];
  search: string;
  selected: Set<string>;
  totalCount: number;
  onSearchChange: (value: string) => void;
  onSelectedChange: React.Dispatch<React.SetStateAction<Set<string>>>;
  onReset: () => void;
  onApply: () => void;
}) {
  const query = search.trim().toLowerCase();
  const shownGroups = useMemo(
    () => groups
      .map((group) => {
        const groupText = `${group.group} ${group.tag ?? ""}`.toLowerCase();
        const cols = query && !groupText.includes(query)
          ? group.cols.filter((col) => `${col.subLabel} ${col.skillName}`.toLowerCase().includes(query))
          : group.cols;
        return { ...group, cols };
      })
      .filter((group) => group.cols.length > 0),
    [groups, query],
  );

  const allColumnNames = useMemo(() => groups.flatMap((group) => group.cols.map((col) => col.skillName)), [groups]);
  const selectedCount = selected.size;
  const allSelected = selectedCount === totalCount;

  const setAll = (checked: boolean) => {
    onSelectedChange(checked ? new Set(allColumnNames) : new Set());
  };

  const toggleColumn = (skillName: string) => {
    onSelectedChange((prev) => {
      const next = new Set(prev);
      if (next.has(skillName)) next.delete(skillName);
      else next.add(skillName);
      return next;
    });
  };

  const toggleGroup = (group: GroupDef) => {
    onSelectedChange((prev) => {
      const next = new Set(prev);
      const names = group.cols.map((col) => col.skillName);
      const everySelected = names.every((name) => next.has(name));
      for (const name of names) {
        if (everySelected) next.delete(name);
        else next.add(name);
      }
      return next;
    });
  };

  return (
    <div
      ref={panelRef}
      className="absolute left-0 top-[calc(100%+8px)] z-[65] w-[360px] overflow-hidden rounded-xl shadow-2xl"
      role="dialog"
      aria-label="Filter Specialist Column"
      style={{ border: "1px solid var(--border)", backgroundColor: "var(--bg-sidebar)" }}
    >
      <div className="px-4 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
        <div className="text-sm font-bold text-primary">Filter Specialist Column</div>
        <div className="mt-1 text-[11px] text-muted">{selectedCount} of {totalCount} columns shown</div>
      </div>

      <div className="space-y-3 p-3">
        <div className="relative">
          <svg className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search column..."
            className="w-full rounded-lg py-2 pl-8 pr-3 text-sm outline-none transition-colors focus:ring-1 focus:ring-blue-500"
            style={{ border: "1px solid var(--input-border)", backgroundColor: "var(--input-bg)", color: "var(--input-text)" }}
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAll(true)}
            className="flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors"
            style={{ border: "1px solid var(--border)", backgroundColor: allSelected ? "var(--nav-active-bg)" : "var(--bg-elevated)", color: allSelected ? "var(--nav-active-text)" : "var(--text-secondary)" }}
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => setAll(false)}
            className="flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors"
            style={{ border: "1px solid var(--border)", backgroundColor: selectedCount === 0 ? "var(--nav-active-bg)" : "var(--bg-elevated)", color: selectedCount === 0 ? "var(--nav-active-text)" : "var(--text-secondary)" }}
          >
            Clear All
          </button>
        </div>
      </div>

      <div className="max-h-[380px] overflow-y-auto px-3 pb-3">
        {shownGroups.length === 0 ? (
          <div className="rounded-lg px-3 py-6 text-center text-xs text-muted" style={{ border: "1px solid var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}>
            No columns found.
          </div>
        ) : shownGroups.map((group) => {
          const groupNames = group.cols.map((col) => col.skillName);
          const checkedCount = groupNames.filter((name) => selected.has(name)).length;
          const groupChecked = checkedCount === groupNames.length;
          const groupMixed = checkedCount > 0 && checkedCount < groupNames.length;

          return (
            <div key={`${group.group}-${group.tag ?? ""}`} className="mb-3 rounded-lg" style={{ border: "1px solid var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-2">
                <input
                  type="checkbox"
                  checked={groupChecked}
                  aria-checked={groupMixed ? "mixed" : groupChecked}
                  onChange={() => toggleGroup(group)}
                  className="h-4 w-4 rounded"
                  style={{ accentColor: "#2563eb" }}
                />
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-primary">
                  {group.group}{group.tag ? ` [${group.tag}]` : ""}
                </span>
                <span className="text-[10px] text-muted">{checkedCount}/{groupNames.length}</span>
              </label>
              <div className="space-y-1 px-3 pb-3">
                {group.cols.map((col) => (
                  <label key={col.skillName} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={selected.has(col.skillName)}
                      onChange={() => toggleColumn(col.skillName)}
                      className="h-3.5 w-3.5 rounded"
                      style={{ accentColor: "#2563eb" }}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs text-secondary">{col.subLabel}</span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderTop: "1px solid var(--border)" }}>
        <div className="text-[11px] font-medium text-muted">{selectedCount} of {totalCount} columns shown</div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReset}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            style={{ border: "1px solid var(--border)", backgroundColor: "var(--bg-elevated)", color: "var(--text-secondary)" }}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onApply}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

function HeatmapView({
  employees, groups, cols, skillIdMap, ratings, dirty,
  editingCell, hoverRow, hoverCol, sortConfig, inputRef,
  readOnly, highlightedCells, onCellClick, onCellRightClick, onInputBlur, onHoverRow, onHoverCol, onColumnSort, onEmployeeClick, onDeletePoint,
}: {
  employees: Employee[];
  groups: GroupDef[];
  cols: FlatCol[];
  skillIdMap: Map<string, string>;
  ratings: Map<CellKey, EmployeeSkillRating>;
  dirty: Map<CellKey, DirtyEntry>;
  editingCell: CellKey | null;
  hoverRow: number;
  hoverCol: number;
  sortConfig: SortConfig;
  inputRef: React.RefObject<HTMLInputElement | null>;
  readOnly: boolean;
  highlightedCells: Set<CellKey>;
  onCellClick: (empId: string, skillName: string) => void;
  onCellRightClick: (e: React.MouseEvent, empId: string, skillName: string) => void;
  onInputBlur: (empId: string, skillName: string, value: string) => void;
  onHoverRow: (idx: number) => void;
  onHoverCol: (idx: number) => void;
  onColumnSort: (skillName: string) => void;
  onEmployeeClick: (emp: Employee) => void;
  onDeletePoint: (target: DeletePointTarget) => void;
}) {
  const [deleteActionCell, setDeleteActionCell] = useState<CellKey | null>(null);
  const cellClickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (cellClickTimeoutRef.current) clearTimeout(cellClickTimeoutRef.current);
    };
  }, []);

  const darkenHeaderColor = (hex: string, amount = 0.68, alpha = 1) => {
    const clean = hex.replace("#", "");
    const value = Number.parseInt(clean.length === 3
      ? clean.split("").map((char) => char + char).join("")
      : clean, 16);
    if (!Number.isFinite(value)) return hex;

    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    const dark = { r: 17, g: 24, b: 39 };
    const mix = (channel: number, target: number) => Math.round(channel + (target - channel) * amount);

    return `rgba(${mix(r, dark.r)}, ${mix(g, dark.g)}, ${mix(b, dark.b)}, ${alpha})`;
  };

  const frozenDividerShadow = "8px 0 14px -12px rgba(0, 0, 0, 0.9)";
  const headerShadow = "0 10px 18px -16px rgba(0, 0, 0, 0.9)";
  const matrixCellWidth = 76;
  const matrixCellHeight = 30;
  const frozenColumnsWidth = 42 + 130 + 90;
  const headerTextWrapStyle = {
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    hyphens: "auto",
  } as const;

  return (
    <table className="border-separate border-spacing-0" style={{ tableLayout: "fixed", width: frozenColumnsWidth + cols.length * matrixCellWidth }}>
      <colgroup>
        <col style={{ width: 42, minWidth: 42, maxWidth: 42 }} />
        <col style={{ width: 130, minWidth: 130, maxWidth: 130 }} />
        <col style={{ width: 90, minWidth: 90, maxWidth: 90 }} />
        {cols.map((col, ci) => (
          <col key={`${col.skillName}-${ci}`} style={{ width: matrixCellWidth, minWidth: matrixCellWidth, maxWidth: matrixCellWidth }} />
        ))}
      </colgroup>
      <thead className="sticky top-0 z-50" style={{ backgroundColor: "var(--bg-sidebar)", boxShadow: headerShadow}}>
        {/* Row 1: Schwierigkeit */}
        <tr>
          <th className="sticky left-0 z-50 px-3 py-1 text-left text-[10px] font-bold uppercase tracking-wider"
            style={{ backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)", boxShadow: frozenDividerShadow, color: "var(--text-muted)" }} colSpan={3}>
            Schwierigkeit
          </th>
          {cols.map((col, ci) => (
            <th key={ci} className="px-1 py-1 text-center text-[10px] font-bold min-w-[76px]"
              style={{ width: matrixCellWidth, minWidth: matrixCellWidth, maxWidth: matrixCellWidth, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}>
              {col.schwierigkeit}
            </th>
          ))}
        </tr>

        {/* Row 2: Group headers */}
        <tr>
          <th className="sticky left-0 z-50" rowSpan={2} style={{ minWidth: 42, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)" }}></th>
          <th className="sticky left-[42px] z-50" rowSpan={2} style={{ minWidth: 130, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)" }}></th>
          <th className="sticky left-[172px] z-50 px-2 py-1 text-[10px] font-bold uppercase"
            rowSpan={2} style={{ minWidth: 90, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)", boxShadow: frozenDividerShadow, color: "var(--text-muted)" }}>
            Jabatan
          </th>
          {groups.map((g, gi) => {
            const coverage = computeGroupCoverage(employees, g, skillIdMap, ratings, dirty);
            return (
              <th key={gi} colSpan={g.cols.length}
                className="px-1.5 py-2 text-center text-[10px] font-extrabold leading-tight"
                style={{
                  backgroundColor: darkenHeaderColor(g.headerBg, 0.66, 1),
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  color: "#F8FAFC",
                }}>
                <div style={headerTextWrapStyle}>{g.group}{g.tag ? ` [${g.tag}]` : ""}</div>
                <div className="mt-1 h-1 w-full rounded-full bg-white/20 overflow-hidden">
                  <div className="h-full rounded-full bg-white/55 transition-all" style={{ width: `${coverage}%` }} />
                </div>
              </th>
            );
          })}
        </tr>

        {/* Row 3: Sub-column headers */}
        <tr>
          {cols.map((col, ci) => {
            const isSorted = sortConfig?.skillName === col.skillName;
            return (
              <th key={ci}
                className="px-1.5 py-2 text-center text-[10px] font-bold cursor-pointer hover:brightness-95 transition-all"
                style={{
                  backgroundColor: darkenHeaderColor(col.subBg, 0.58, 1),
                  width: matrixCellWidth,
                  minWidth: matrixCellWidth,
                  maxWidth: matrixCellWidth,
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  color: "#F8FAFC",
                }}
                title={`${col.subLabel} — Click to sort`}
                onClick={() => onColumnSort(col.skillName)}>
                <div className="whitespace-normal leading-tight" style={headerTextWrapStyle}>{col.subLabel}</div>
                {isSorted && <span className="text-blue-200 text-[8px]">{sortConfig?.direction === "desc" ? " ▼" : " ▲"}</span>}
              </th>
            );
          })}
        </tr>

        {/* Row 4: Staff / Jabatan */}
        <tr style={{ backgroundColor: "var(--bg-sidebar)" }}>
          <th className="sticky left-0 z-50 px-2 py-1.5 text-[10px] font-bold text-center uppercase"
            style={{ minWidth: 42, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>No</th>
          <th className="sticky left-[42px] z-50 px-2 py-1.5 text-[10px] font-bold text-left uppercase"
            style={{ minWidth: 130, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>Staff</th>
          <th className="sticky left-[172px] z-50 px-2 py-1.5 text-[10px] font-bold text-left uppercase"
            style={{ minWidth: 90, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border)", boxShadow: frozenDividerShadow, color: "var(--text-muted)" }}>Jabatan</th>
          {cols.map((_, ci) => (
            <th
              key={ci}
              style={{ width: matrixCellWidth, minWidth: matrixCellWidth, maxWidth: matrixCellWidth, backgroundColor: "var(--bg-sidebar)", border: "1px solid var(--border-subtle)" }}
            />
          ))}
        </tr>
      </thead>

      <tbody>
        {employees.map((emp, empIdx) => {
          const isRowHovered = hoverRow === empIdx;
          const rowBg = isRowHovered ? "var(--nav-active-bg)" : empIdx % 2 === 0 ? "var(--bg-elevated)" : "var(--bg-subtle)";
          return (
            <tr key={emp.id}
              onMouseEnter={() => onHoverRow(empIdx)} onMouseLeave={() => onHoverRow(-1)}>
              <td className="sticky left-0 z-30 px-2 py-1.5 text-center text-[10px] font-medium"
                style={{ width: 42, minWidth: 42, maxWidth: 42, height: matrixCellHeight, backgroundColor: rowBg, border: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}>
                {getStaffDisplayNumber(emp.name) ?? empIdx + 1}
              </td>
              <td className="sticky left-[42px] z-30 px-2 py-1.5 cursor-pointer group"
                style={{ width: 130, minWidth: 130, maxWidth: 130, height: matrixCellHeight, backgroundColor: rowBg, border: "1px solid var(--border-subtle)" }}
                onClick={() => onEmployeeClick(emp)}>
                <div className="truncate text-xs font-semibold group-hover:text-blue-600 transition-colors" style={{ color: "var(--text-primary)" }}>{emp.name}</div>
              </td>
              <td className="sticky left-[172px] z-30 px-2 py-1.5"
                style={{ width: 90, minWidth: 90, maxWidth: 90, height: matrixCellHeight, backgroundColor: rowBg, border: "1px solid var(--border-subtle)", boxShadow: frozenDividerShadow }}>
                <div className="truncate text-[10px]" style={{ color: "var(--text-muted)" }}>{emp.position || "-"}</div>
              </td>

              {cols.map((col, ci) => {
                const skillId = skillIdMap.get(col.skillName);
                const cellKey: CellKey = `${emp.id}:${skillId || "?"}`;
                const val = getCellValue(emp.id, col.skillName, skillIdMap, ratings, dirty);
                const isEditing = editingCell === cellKey;
                const isDirtyCell = skillId ? dirty.has(cellKey) : false;
                const isHighlightedCell = highlightedCells.has(cellKey);
                const isDeleteActionOpen = deleteActionCell === cellKey;
                const isColHovered = hoverCol === ci;
                const hasPoint = Boolean(skillId && (val.rating > 0 || val.label || val.display));
                const colorInfo = val.label && LABEL_COLORS[val.label]
                  ? LABEL_COLORS[val.label]
                  : RATING_COLORS[Math.min(val.rating, 6)] || RATING_COLORS[0];

                return (
                  <td key={ci}
                    className={`relative text-center transition-all duration-300 ${readOnly ? "cursor-default" : "cursor-pointer"} ${isDirtyCell ? "ring-2 ring-inset ring-amber-400" : ""} ${isHighlightedCell ? "ring-2 ring-inset ring-green-400" : ""} ${isDeleteActionOpen ? "ring-2 ring-inset ring-red-300" : ""} ${isColHovered && isRowHovered ? "ring-2 ring-inset ring-blue-300" : ""}`}
                    style={{ width: matrixCellWidth, minWidth: matrixCellWidth, maxWidth: matrixCellWidth, height: matrixCellHeight, border: "1px solid var(--border-subtle)" }}
                    onMouseEnter={() => onHoverCol(ci)}
                    onMouseLeave={() => onHoverCol(-1)}
                    onClick={() => {
                      if (deleteActionCell && deleteActionCell !== cellKey) setDeleteActionCell(null);
                      if (readOnly) return;
                      if (cellClickTimeoutRef.current) clearTimeout(cellClickTimeoutRef.current);
                      cellClickTimeoutRef.current = setTimeout(() => {
                        onCellClick(emp.id, col.skillName);
                        cellClickTimeoutRef.current = null;
                      }, 180);
                    }}
                    onDoubleClick={(event) => {
                      if (!hasPoint || !skillId || isEditing) return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (cellClickTimeoutRef.current) {
                        clearTimeout(cellClickTimeoutRef.current);
                        cellClickTimeoutRef.current = null;
                      }
                      setDeleteActionCell((current) => current === cellKey ? null : cellKey);
                    }}
                    onContextMenu={(e) => {
                      if (readOnly) {
                        e.preventDefault();
                        return;
                      }
                      onCellRightClick(e, emp.id, col.skillName);
                    }}>
                    {isEditing ? (
                      <input ref={inputRef} defaultValue={val.display}
                        onBlur={(e) => onInputBlur(emp.id, col.skillName, e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") (e.target as HTMLInputElement).blur(); }}
                        className="h-full w-full px-1 text-center text-xs font-bold border-0 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-blue-100 dark:bg-blue-950/80"
                        maxLength={1} onClick={(e) => e.stopPropagation()} />
                    ) : (
                      <>
                        <div className="flex h-full w-full items-center justify-center px-1 text-xs font-bold leading-none transition-colors" style={{
                          backgroundColor: val.rating > 0 || val.label ? colorInfo.bg : "transparent",
                          color: val.rating > 0 || val.label ? colorInfo.text : "var(--text-disabled)",
                        }}>
                          {val.display || "-"}
                        </div>
                        {hasPoint && skillId && isDeleteActionOpen && (
                          <button
                            type="button"
                            aria-label={`Delete point ${emp.name} ${col.subLabel}`}
                            title="Delete point"
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setDeleteActionCell(null);
                              onDeletePoint({
                                employeeId: emp.id,
                                employeeName: emp.name,
                                skillId,
                                skillName: col.skillName,
                                skillLabel: col.subLabel,
                                display: val.display,
                              });
                            }}
                            className="absolute right-0.5 top-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-sm shadow-sm transition-colors focus:outline-none"
                            style={{
                              backgroundColor: "rgba(220, 38, 38, 0.96)",
                              color: "#fff",
                            }}
                          >
                            <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.4} stroke="currentColor" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        )}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}


// ═══════════════════════════════════════════════════════════
// RADAR VIEW
// ═══════════════════════════════════════════════════════════

function RadarView({
  employees, groups, cols, isAllTab, skillIdMap, ratings, dirty, onEmployeeClick,
}: {
  employees: Employee[];
  groups: GroupDef[];
  cols: FlatCol[];
  isAllTab: boolean;
  skillIdMap: Map<string, string>;
  ratings: Map<CellKey, EmployeeSkillRating>;
  dirty: Map<CellKey, DirtyEntry>;
  onEmployeeClick: (emp: Employee) => void;
}) {
  return (
    <div className="p-5">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {employees.map((emp) => {
          // Compute radar data based on tab mode
          let chartData: { label: string; value: number }[];
          if (isAllTab) {
            const data = getEmployeeSkillsForRadar(emp.id, groups, skillIdMap, ratings, dirty);
            chartData = data.map((d) => ({ label: d.group, value: d.avgRating }));
          } else {
            chartData = getEmployeeSkillsByCols(emp.id, cols, skillIdMap, ratings, dirty);
          }

          const rated = chartData.filter((d) => d.value > 0).length;
          const avgRating = rated > 0 ? Math.round(chartData.reduce((s, d) => s + d.value, 0) / rated * 10) / 10 : 0;

          return (
            <div key={emp.id}
              onClick={() => onEmployeeClick(emp)}
              className="rounded-xl p-4 cursor-pointer transition-all group surface border-theme"
              onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.borderColor = "#93c5fd"; (e.currentTarget as HTMLDivElement).style.boxShadow = "0 1px 4px rgba(0,0,0,0.1)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border)"; (e.currentTarget as HTMLDivElement).style.boxShadow = ""; }}
            >
              <div className="flex items-center gap-2 mb-2">
                <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px] font-bold shrink-0">
                  {emp.name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate group-hover:text-blue-600 transition-colors text-primary">{emp.name}</div>
                  <div className="text-[10px] text-muted">{emp.position || "—"}</div>
                </div>
              </div>
              <div className="flex justify-center">
                <RadarChart data={chartData} size={180} showLabels={false} />
              </div>
              <div className="flex items-center justify-between mt-2 text-[10px] text-muted">
                <span>Avg: <strong className="text-secondary">{avgRating}</strong></span>
                <span>{rated}/{chartData.length} {isAllTab ? "groups" : "skills"}</span>
              </div>
            </div>
          );
        })}
      </div>
      {employees.length === 0 && (
        <div className="text-center py-16 text-muted text-sm">No employees match the current filter.</div>
      )}
    </div>
  );
}


// ═══════════════════════════════════════════════════════════
// LIST VIEW
// ═══════════════════════════════════════════════════════════

function ListView({
  employees, groups, cols, skillIdMap, ratings, dirty, onEmployeeClick,
}: {
  employees: Employee[];
  groups: GroupDef[];
  cols: FlatCol[];
  skillIdMap: Map<string, string>;
  ratings: Map<CellKey, EmployeeSkillRating>;
  dirty: Map<CellKey, DirtyEntry>;
  onEmployeeClick: (emp: Employee) => void;
}) {
  return (
    <div className="p-5">
      <div className="space-y-2">
        {employees.map((emp, idx) => {
          const radarData = getEmployeeSkillsForRadar(emp.id, groups, skillIdMap, ratings, dirty);
          const rated = radarData.filter((d) => d.avgRating > 0).length;
          const avgRating = rated > 0 ? radarData.reduce((s, d) => s + d.avgRating, 0) / rated : 0;
          const totalRated = cols.filter((c) => getCellValue(emp.id, c.skillName, skillIdMap, ratings, dirty).rating > 0).length;
          const topSkills = cols
            .map((c) => ({ name: c.skillName, sub: c.subLabel, val: getCellValue(emp.id, c.skillName, skillIdMap, ratings, dirty) }))
            .filter((s) => s.val.rating >= 4)
            .slice(0, 6);

          return (
            <div key={emp.id}
              onClick={() => onEmployeeClick(emp)}
              className="flex items-center gap-4 rounded-lg px-4 py-3 cursor-pointer transition-all surface border-theme"
              onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.borderColor = "#93c5fd"; (e.currentTarget as HTMLDivElement).style.boxShadow = "0 1px 4px rgba(0,0,0,0.08)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border)"; (e.currentTarget as HTMLDivElement).style.boxShadow = ""; }}
            >
              <div className="text-xs text-muted font-medium w-6 text-center shrink-0">{idx + 1}</div>
              <div className="flex items-center gap-3 min-w-[180px]">
                <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold shrink-0">
                  {emp.name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                </div>
                <div>
                  <div className="text-sm font-semibold text-primary">{emp.name}</div>
                  <div className="text-[10px] text-muted">{emp.position || "—"}</div>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted shrink-0">
                <span>Avg <strong className="text-secondary">{Math.round(avgRating * 10) / 10}</strong></span>
                <span>{totalRated}/{cols.length} skills</span>
              </div>
              <div className="flex flex-wrap gap-1 flex-1">
                {topSkills.map((s) => {
                  const ci = s.val.label && LABEL_COLORS[s.val.label] ? LABEL_COLORS[s.val.label] : RATING_COLORS[Math.min(s.val.rating, 6)];
                  return (
                    <span key={s.name} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: ci.bg, color: ci.text }}>
                      {s.val.display} {s.sub.length > 15 ? s.sub.slice(0, 14) + "…" : s.sub}
                    </span>
                  );
                })}
                {topSkills.length === 0 && <span className="text-[10px] text-muted italic">No advanced skills yet</span>}
              </div>
              <svg className="h-4 w-4 text-muted shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </div>
          );
        })}
      </div>
      {employees.length === 0 && (
        <div className="text-center py-16 text-muted text-sm">No employees match the current filter.</div>
      )}
    </div>
  );
}
