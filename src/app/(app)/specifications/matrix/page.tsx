"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import type { Employee, Skill, EmployeeSkillRating } from "@/types";
import EmployeeSidebar from "@/components/matrix/EmployeeSidebar";
import RadarChart from "@/components/matrix/RadarChart";
import SpecialistPointSearch from "@/components/specifications/SpecialistPointSearch";
import {
  type CellKey, type ViewMode, type DirtyEntry, type FlatCol, type SortConfig, type GroupDef,
  TAB_GROUPS, RATING_COLORS, LABEL_COLORS,
  getCellValue, parseInputValue, cycleRating, computeGroupCoverage,
  getEmployeeSkillsForRadar, getEmployeeSkillsByCols,
} from "@/lib/matrix-utils";

// ═══════════════════════════════════════════════════════════
// MAIN PAGE
// ═══════════════════════════════════════════════════════════

export default function MatrixPage() {
  // ─── Data state ────────────────────────────────────────
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [ratings, setRatings] = useState<Map<CellKey, EmployeeSkillRating>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // ─── UI state ──────────────────────────────────────────
  const [dirty, setDirty] = useState<Map<CellKey, DirtyEntry>>(new Map());
  const [saving, setSaving] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("heatmap");
  const [activeTab, setActiveTab] = useState(0);
  const [searchName, setSearchName] = useState("");
  const [editingCell, setEditingCell] = useState<CellKey | null>(null);
  const [hoverRow, setHoverRow] = useState<number>(-1);
  const [hoverCol, setHoverCol] = useState<number>(-1);
  const [sortConfig, setSortConfig] = useState<SortConfig>(null);
  const [sidebarEmployee, setSidebarEmployee] = useState<Employee | null>(null);
  const [compareEmployee, setCompareEmployee] = useState<Employee | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isAllTab = activeTab === 0;

  // ─── Derived data ──────────────────────────────────────
  const skillIdMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of skills) m.set(s.name, s.id);
    return m;
  }, [skills]);

  const activeGroups = TAB_GROUPS[activeTab].groups;
  const activeCols: FlatCol[] = useMemo(
    () => activeGroups.flatMap((g) => g.cols.map((c) => ({ ...c, headerBg: g.headerBg, subBg: g.subBg, group: g.group }))),
    [activeGroups],
  );

  const filteredEmployees = useMemo(() => {
    let list = employees;
    if (searchName) list = list.filter((e) => e.name.toLowerCase().includes(searchName.toLowerCase()));
    if (sortConfig) {
      list = [...list].sort((a, b) => {
        const va = getCellValue(a.id, sortConfig.skillName, skillIdMap, ratings, dirty).rating;
        const vb = getCellValue(b.id, sortConfig.skillName, skillIdMap, ratings, dirty).rating;
        return sortConfig.direction === "asc" ? va - vb : vb - va;
      });
    }
    return list;
  }, [employees, searchName, sortConfig, skillIdMap, ratings, dirty]);

  // ─── Data fetching ─────────────────────────────────────
  useEffect(() => {
    Promise.all([
      fetch("/api/employees").then((r) => r.json()),
      // /ensure: pastikan semua skill kolom matrix ada di DB (auto-provision)
      // supaya tiap sel bisa diisi walau DB kosong/kurang lengkap.
      fetch("/api/skills/ensure", { method: "POST" }).then((r) => r.json()),
      fetch("/api/employee-skills").then((r) => r.json()),
    ]).then(([emps, sks, rats]) => {
      setEmployees(emps.filter((e: Employee) => e.status === "ACTIVE"));
      setSkills(sks);
      const map = new Map<CellKey, EmployeeSkillRating>();
      for (const r of rats) map.set(`${r.employeeId}:${r.skillId}`, r);
      setRatings(map);
    }).catch(() => setError("Failed to load.")).finally(() => setLoading(false));
  }, []);

  // ─── Cell editing ──────────────────────────────────────
  const handleCellClick = useCallback((empId: string, skillName: string) => {
    const skillId = skillIdMap.get(skillName);
    if (!skillId) return;
    const val = getCellValue(empId, skillName, skillIdMap, ratings, dirty);
    const next = cycleRating(val);
    const key: CellKey = `${empId}:${skillId}`;
    setDirty((p) => { const n = new Map(p); n.set(key, next); return n; });
  }, [skillIdMap, ratings, dirty]);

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
      setDirty((p) => { const n = new Map(p); n.set(key, parsed); return n; });
    }
    setEditingCell(null);
  }, [skillIdMap]);

  const handleColumnSort = useCallback((skillName: string) => {
    setSortConfig((prev) => {
      if (prev?.skillName === skillName) {
        return prev.direction === "desc" ? { skillName, direction: "asc" } : null;
      }
      return { skillName, direction: "desc" };
    });
  }, []);

  // ─── Save ──────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    if (dirty.size === 0 || saving) return;
    setSaving(true); setError("");
    try {
      const items = Array.from(dirty.entries()).map(([key, val]) => {
        const [employeeId, skillId] = key.split(":");
        return { employeeId, skillId, ...val };
      });
      const res = await fetch("/api/employee-skills", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) throw new Error();
      setRatings((p) => {
        const n = new Map(p);
        for (const [k, v] of dirty) {
          const [eid, sid] = k.split(":");
          n.set(k, { id: "", employeeId: eid, skillId: sid, ...v });
        }
        return n;
      });
      setDirty(new Map());
    } catch { setError("Failed to save."); }
    finally { setSaving(false); }
  }, [dirty, saving]);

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
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 shrink-0"
        style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-sidebar)" }}>
        <div>
          <h1 className="text-lg font-bold text-primary">SPECIALIST LIST</h1>
          <p className="text-xs text-muted">
            {employees.length} employees · {isAllTab ? "All tab is view-only" : "Click cell to rate, right-click for manual input"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* View mode toggle */}
          <div className="flex rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)", background: "var(--bg-subtle)" }}>
            {(["heatmap", "radar", "list"] as const).map((mode) => (
              <button key={mode} onClick={() => setViewMode(mode)}
                className="px-3 py-1.5 text-xs font-medium capitalize transition-colors"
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

          <SpecialistPointSearch skills={skills} />

          <div className="w-px h-6" style={{ background: "var(--border)" }} />

          {/* Search */}
          <div className="relative">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
            <input value={searchName} onChange={(e) => setSearchName(e.target.value)}
              placeholder="Search employee..."
              className="rounded-lg pl-8 pr-3 py-1.5 text-sm w-44 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-colors"
              style={{ border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }} />
          </div>

          {/* Compare toggle */}
          <button onClick={() => { setCompareMode(!compareMode); if (compareMode) setCompareEmployee(null); }}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
            style={compareMode
              ? { border: "1px solid #fcd34d", background: "#fffbeb", color: "#92400e" }
              : { border: "1px solid var(--border)", color: "var(--text-secondary)" }
            }
            onMouseEnter={e => { if (!compareMode) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
            onMouseLeave={e => { if (!compareMode) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
            </svg>
            Compare
          </button>

          {/* Save */}
          <div className="flex items-center gap-2">
            {dirty.size > 0 && <span className="text-xs text-amber-600 font-semibold">{dirty.size} unsaved</span>}
            <button onClick={handleSave} disabled={dirty.size === 0 || saving}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 transition-colors">
              {saving ? "Saving..." : "Save All"}
            </button>
          </div>
        </div>
      </div>

      {/* TABS */}
      <div className="flex items-center gap-1 px-5 py-1 shrink-0 overflow-x-auto"
        style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-sidebar)" }}>
        {TAB_GROUPS.map((tab, i) => (
          <button key={i} onClick={() => { setActiveTab(i); setSortConfig(null); }}
            className="px-3 py-2 text-xs font-medium rounded-t-lg whitespace-nowrap transition-colors"
            style={activeTab === i
              ? { background: "var(--nav-active-bg)", color: "var(--nav-active-text)", borderBottom: "2px solid var(--nav-active-text)" }
              : { color: "var(--text-muted)" }
            }
            onMouseEnter={e => { if (activeTab !== i) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
            onMouseLeave={e => { if (activeTab !== i) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
          >
            {tab.label}
            <span className="ml-1 text-[10px] text-muted">{tab.groups.flatMap((g) => g.cols).length}</span>
          </button>
        ))}
      </div>

      {error && <div className="mx-5 mt-2 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</div>}

      {/* ═══ MAIN CONTENT ═══ */}
      <div className="flex-1 overflow-auto">
        {viewMode === "heatmap" && (
          <HeatmapView
            employees={filteredEmployees}
            groups={activeGroups}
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
            onCellClick={handleCellClick}
            onCellRightClick={handleCellRightClick}
            onInputBlur={handleInputBlur}
            onHoverRow={setHoverRow}
            onHoverCol={setHoverCol}
            onColumnSort={handleColumnSort}
            onEmployeeClick={handleEmployeeClick}
          />
        )}
        {viewMode === "radar" && (
          <RadarView
            employees={filteredEmployees}
            groups={activeGroups}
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
            groups={activeGroups}
            cols={activeCols}
            skillIdMap={skillIdMap}
            ratings={ratings}
            dirty={dirty}
            onEmployeeClick={handleEmployeeClick}
          />
        )}
      </div>

      {/* ═══ SIDEBAR ═══ */}
      {sidebarEmployee && (
        <EmployeeSidebar
          employee={sidebarEmployee}
          groups={activeGroups}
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

function HeatmapView({
  employees, groups, cols, skillIdMap, ratings, dirty,
  editingCell, hoverRow, hoverCol, sortConfig, inputRef,
  readOnly, onCellClick, onCellRightClick, onInputBlur, onHoverRow, onHoverCol, onColumnSort, onEmployeeClick,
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
  onCellClick: (empId: string, skillName: string) => void;
  onCellRightClick: (e: React.MouseEvent, empId: string, skillName: string) => void;
  onInputBlur: (empId: string, skillName: string, value: string) => void;
  onHoverRow: (idx: number) => void;
  onHoverCol: (idx: number) => void;
  onColumnSort: (skillName: string) => void;
  onEmployeeClick: (emp: Employee) => void;
}) {
  const darkenHeaderColor = (hex: string, amount = 0.68, alpha = 0.86) => {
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

  return (
    <table className="border-collapse">
      <thead className="sticky top-0 z-20">
        {/* Row 1: Schwierigkeit */}
        <tr>
          <th className="sticky left-0 z-30 px-3 py-1 text-left text-[10px] font-bold uppercase tracking-wider"
            style={{ background: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }} colSpan={3}>
            Schwierigkeit
          </th>
          {cols.map((col, ci) => (
            <th key={ci} className="px-1 py-1 text-center text-[10px] font-bold min-w-[64px]"
              style={{ border: "1px solid var(--border-subtle)", background: "var(--bg-sidebar)", color: "var(--text-muted)" }}>
              {col.schwierigkeit}
            </th>
          ))}
        </tr>

        {/* Row 2: Group headers */}
        <tr>
          <th className="sticky left-0 z-30" rowSpan={2} style={{ minWidth: 42, background: "var(--bg-sidebar)", border: "1px solid var(--border)" }}></th>
          <th className="sticky left-[42px] z-30" rowSpan={2} style={{ minWidth: 130, background: "var(--bg-sidebar)", border: "1px solid var(--border)" }}></th>
          <th className="sticky left-[172px] z-30 px-2 py-1 text-[10px] font-bold uppercase"
            rowSpan={2} style={{ minWidth: 90, background: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>
            Jabatan
          </th>
          {groups.map((g, gi) => {
            const coverage = computeGroupCoverage(employees, g, skillIdMap, ratings, dirty);
            return (
              <th key={gi} colSpan={g.cols.length}
                className="px-2 py-1.5 text-center text-[10px] font-extrabold"
                style={{
                  backgroundColor: darkenHeaderColor(g.headerBg, 0.66, 0.9),
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  color: "#F8FAFC",
                }}>
                <div>{g.group}{g.tag ? ` [${g.tag}]` : ""}</div>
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
                className="px-1 py-1.5 text-center text-[10px] font-bold cursor-pointer hover:brightness-95 transition-all"
                style={{
                  backgroundColor: darkenHeaderColor(col.subBg, 0.58, 0.82),
                  minWidth: 64,
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  color: "#F8FAFC",
                }}
                title={`${col.subLabel} — Click to sort`}
                onClick={() => onColumnSort(col.skillName)}>
                <div className="leading-snug whitespace-normal">{col.subLabel}</div>
                {isSorted && <span className="text-blue-200 text-[8px]">{sortConfig?.direction === "desc" ? " ▼" : " ▲"}</span>}
              </th>
            );
          })}
        </tr>

        {/* Row 4: Staff / Jabatan */}
        <tr style={{ background: "var(--bg-sidebar)" }}>
          <th className="sticky left-0 z-30 px-2 py-1.5 text-[10px] font-bold text-center uppercase"
            style={{ minWidth: 42, background: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>No</th>
          <th className="sticky left-[42px] z-30 px-2 py-1.5 text-[10px] font-bold text-left uppercase"
            style={{ minWidth: 130, background: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>Staff</th>
          <th className="sticky left-[172px] z-30 px-2 py-1.5 text-[10px] font-bold text-left uppercase"
            style={{ minWidth: 90, background: "var(--bg-sidebar)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>Jabatan</th>
          {cols.map((_, ci) => <th key={ci} style={{ border: "1px solid var(--border-subtle)", background: "var(--bg-sidebar)" }} />)}
        </tr>
      </thead>

      <tbody>
        {employees.map((emp, empIdx) => {
          const isRowHovered = hoverRow === empIdx;
          const rowBg = isRowHovered ? "var(--nav-active-bg)" : empIdx % 2 === 0 ? "var(--bg-elevated)" : "var(--bg-subtle)";
          return (
            <tr key={emp.id}
              onMouseEnter={() => onHoverRow(empIdx)} onMouseLeave={() => onHoverRow(-1)}>
              <td className="sticky left-0 z-10 px-2 py-1.5 text-center text-[10px] font-medium"
                style={{ background: rowBg, border: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}>
                {empIdx + 1}
              </td>
              <td className="sticky left-[42px] z-10 px-2 py-1.5 cursor-pointer group"
                style={{ background: rowBg, border: "1px solid var(--border-subtle)" }}
                onClick={() => onEmployeeClick(emp)}>
                <div className="text-xs font-semibold group-hover:text-blue-600 transition-colors" style={{ color: "var(--text-primary)" }}>{emp.name}</div>
              </td>
              <td className="sticky left-[172px] z-10 px-2 py-1.5"
                style={{ background: rowBg, border: "1px solid var(--border-subtle)" }}>
                <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>{emp.position || "-"}</div>
              </td>

              {cols.map((col, ci) => {
                const skillId = skillIdMap.get(col.skillName);
                const cellKey: CellKey = `${emp.id}:${skillId || "?"}`;
                const val = getCellValue(emp.id, col.skillName, skillIdMap, ratings, dirty);
                const isEditing = editingCell === cellKey;
                const isDirtyCell = skillId ? dirty.has(cellKey) : false;
                const isColHovered = hoverCol === ci;
                const colorInfo = val.label && LABEL_COLORS[val.label]
                  ? LABEL_COLORS[val.label]
                  : RATING_COLORS[Math.min(val.rating, 6)] || RATING_COLORS[0];

                return (
                  <td key={ci}
                    className={`text-center transition-all ${readOnly ? "cursor-default" : "cursor-pointer"} ${isDirtyCell ? "ring-2 ring-inset ring-amber-400" : ""} ${isColHovered && isRowHovered ? "ring-2 ring-inset ring-blue-300" : ""}`}
                    style={{ minWidth: 64, border: "1px solid var(--border-subtle)" }}
                    onMouseEnter={() => onHoverCol(ci)} onMouseLeave={() => onHoverCol(-1)}
                    onClick={() => { if (!readOnly) onCellClick(emp.id, col.skillName); }}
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
                        className="w-full px-1 py-1.5 text-center text-xs font-bold border-0 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-blue-100 dark:bg-blue-950/80"
                        maxLength={1} onClick={(e) => e.stopPropagation()} />
                    ) : (
                      <div className="px-1 py-1.5 text-xs font-bold transition-colors" style={{
                        backgroundColor: val.rating > 0 || val.label ? colorInfo.bg : "transparent",
                        color: val.rating > 0 || val.label ? colorInfo.text : "var(--text-disabled)",
                      }}>
                        {val.display || "-"}
                      </div>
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
