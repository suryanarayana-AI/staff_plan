"use client";

import { useState, useRef, useEffect } from "react";
import type { ViewMode, Employee, Project, GanttConfig } from "@/types";
import { LEAVE_COLORS, ASSIGNMENT_COLORS, getPeriodLabel } from "@/lib/gantt-utils";

type Props = {
  viewMode: ViewMode;
  config: GanttConfig;
  onViewModeChange: (mode: ViewMode) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onAddAssignment: () => void;
  onAddLeave: () => void;
  onGenerateFromOnProcess: () => void;
  onPlanStaffing: (auftragId: string, title: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  filterEmployeeId: string;
  filterProjectId: string;
  onFilterEmployeeChange: (id: string) => void;
  onFilterProjectChange: (id: string) => void;
  employees: Employee[];
  projects: Project[];
  markWeekends: boolean;
  excludeWeekends: boolean;
  onMarkWeekendsChange: (v: boolean) => void;
  onExcludeWeekendsChange: (v: boolean) => void;
};

function projectDisplayName(project: Project): string {
  return project.planningLabel || [project.coordinator, project.code, project.name].filter(Boolean).join(" - ");
}

// Reusable hover helpers
const hoverIn = (e: React.MouseEvent) => {
  (e.currentTarget as HTMLElement).style.background = "var(--nav-hover-bg)";
};
const hoverOut = (e: React.MouseEvent) => {
  (e.currentTarget as HTMLElement).style.background = "";
};

export default function GanttToolbar({
  viewMode, config, onViewModeChange,
  onZoomIn, onZoomOut, canZoomIn, canZoomOut,
  onAddAssignment, onAddLeave, onGenerateFromOnProcess, onPlanStaffing,
  onPrev, onNext, onToday,
  canUndo, canRedo, onUndo, onRedo,
  filterEmployeeId, filterProjectId,
  onFilterEmployeeChange, onFilterProjectChange,
  employees, projects,
  markWeekends, excludeWeekends,
  onMarkWeekendsChange, onExcludeWeekendsChange,
}: Props) {
  const [weekendMenuOpen, setWeekendMenuOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [staffMenuOpen, setStaffMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const staffMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!weekendMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setWeekendMenuOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [weekendMenuOpen]);

  useEffect(() => {
    if (!addMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) setAddMenuOpen(false);
    };
    const keyHandler = (e: KeyboardEvent) => { if (e.key === "Escape") setAddMenuOpen(false); };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => { document.removeEventListener("mousedown", handler); document.removeEventListener("keydown", keyHandler); };
  }, [addMenuOpen]);

  useEffect(() => {
    if (!legendOpen) return;
    const handler = (e: MouseEvent) => {
      if (legendRef.current && !legendRef.current.contains(e.target as Node)) setLegendOpen(false);
    };
    const keyHandler = (e: KeyboardEvent) => { if (e.key === "Escape") setLegendOpen(false); };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => { document.removeEventListener("mousedown", handler); document.removeEventListener("keydown", keyHandler); };
  }, [legendOpen]);

  useEffect(() => {
    if (!staffMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (staffMenuRef.current && !staffMenuRef.current.contains(e.target as Node)) setStaffMenuOpen(false);
    };
    const keyHandler = (e: KeyboardEvent) => { if (e.key === "Escape") setStaffMenuOpen(false); };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => { document.removeEventListener("mousedown", handler); document.removeEventListener("keydown", keyHandler); };
  }, [staffMenuOpen]);

  const staffingProjects = projects.filter((p) => p.auftragId);

  const isDayView = viewMode === "day" || viewMode === "hour";
  const hasActiveFilters = !!filterEmployeeId || !!filterProjectId;
  const periodLabel = getPeriodLabel(config);

  // Shared styles
  const iconBtnStyle: React.CSSProperties = {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
  };
  const ghostBtnStyle: React.CSSProperties = { color: "var(--text-secondary)" };
  const dropdownStyle: React.CSSProperties = {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
  };
  const menuItemStyle: React.CSSProperties = { color: "var(--text-secondary)" };
  const dividerStyle: React.CSSProperties = { borderColor: "var(--border-subtle)" };

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 min-h-[52px]"
      style={{ background: "var(--bg-sidebar)", borderBottom: "1px solid var(--border)" }}
    >
      {/* Title */}
      <div className="flex items-center gap-2 mr-2">
        <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-blue-600">
          <svg className="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
          </svg>
        </div>
        <span className="text-sm font-semibold whitespace-nowrap" style={{ color: "var(--text-primary)" }}>
          Staff Planning
        </span>
      </div>

      {/* Divider */}
      <div className="h-5 w-px mx-1" style={{ background: "var(--border)" }} />

      {/* Zoom cluster */}
      <div className="flex items-center gap-1" title="Zoom: Ctrl+Scroll atau Ctrl +/−">
        <button onClick={onZoomOut} disabled={!canZoomOut} title="Zoom out (Ctrl + −)" aria-label="Zoom out"
          className="flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          style={iconBtnStyle} onMouseEnter={hoverIn} onMouseLeave={hoverOut}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14" />
          </svg>
        </button>

        <div className="flex items-center rounded-lg p-0.5" role="group" aria-label="Zoom level"
          style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)" }}
        >
          {(["hour", "day", "week"] as ViewMode[]).map((mode) => (
            <button key={mode} onClick={() => onViewModeChange(mode)}
              className="px-2.5 py-1 text-xs font-medium rounded-md transition-all capitalize"
              style={viewMode === mode
                ? { background: "var(--bg-elevated)", color: "var(--text-primary)", boxShadow: "0 1px 2px rgba(0,0,0,0.1)" }
                : { color: "var(--text-muted)" }
              }
              onMouseEnter={e => { if (viewMode !== mode) (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
              onMouseLeave={e => { if (viewMode !== mode) (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)"; }}
            >
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
            </button>
          ))}
        </div>

        <button onClick={onZoomIn} disabled={!canZoomIn} title="Zoom in (Ctrl + +)" aria-label="Zoom in"
          className="flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          style={iconBtnStyle} onMouseEnter={hoverIn} onMouseLeave={hoverOut}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m7-7H5" />
          </svg>
        </button>
      </div>

      {/* Navigation */}
      <div className="flex items-center gap-0.5 ml-1">
        <button onClick={onPrev} title="Previous period"
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors"
          style={ghostBtnStyle} onMouseEnter={hoverIn} onMouseLeave={hoverOut}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
        </button>
        <button onClick={onToday}
          className="h-7 px-2.5 rounded-md text-xs font-medium transition-colors"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
          onMouseEnter={hoverIn} onMouseLeave={hoverOut}
        >
          Today
        </button>
        <button onClick={onNext} title="Next period"
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors"
          style={ghostBtnStyle} onMouseEnter={hoverIn} onMouseLeave={hoverOut}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
        </button>
        <span className="ml-1.5 text-sm font-semibold whitespace-nowrap min-w-[120px]" style={{ color: "var(--text-primary)" }}>
          {periodLabel}
        </span>
      </div>

      {/* Divider */}
      <div className="h-5 w-px mx-1" style={{ background: "var(--border)" }} />

      {/* Undo / Redo */}
      <div className="flex items-center gap-0.5">
        {[
          { fn: onUndo, can: canUndo, title: "Undo (Ctrl+Z)", path: "M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" },
          { fn: onRedo, can: canRedo, title: "Redo (Ctrl+Y)", path: "M15 15l6-6m0 0l-6-6m6 6H9a6 6 0 000 12h3" },
        ].map(({ fn, can, title, path }) => (
          <button key={title} onClick={fn} disabled={!can} title={title}
            className="flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            style={ghostBtnStyle} onMouseEnter={hoverIn} onMouseLeave={hoverOut}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d={path} />
            </svg>
          </button>
        ))}
      </div>

      {/* Divider */}
      <div className="h-5 w-px mx-1" style={{ background: "var(--border)" }} />

      {/* Weekend options */}
      {isDayView && (
        <div className="relative" ref={menuRef}>
          <button onClick={() => setWeekendMenuOpen(!weekendMenuOpen)}
            className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors"
            style={excludeWeekends || markWeekends
              ? { border: "1px solid #93c5fd", background: "var(--nav-active-bg)", color: "var(--nav-active-text)" }
              : { border: "1px solid var(--border)", color: "var(--text-secondary)" }
            }
            onMouseEnter={e => { if (!excludeWeekends && !markWeekends) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
            onMouseLeave={e => { if (!excludeWeekends && !markWeekends) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
            </svg>
            Weekends
            {(excludeWeekends || markWeekends) && <span className="h-1.5 w-1.5 rounded-full bg-blue-500 flex-shrink-0" />}
            <svg className={`h-3 w-3 transition-transform flex-shrink-0 ${weekendMenuOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </button>

          {weekendMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 z-50 w-52 rounded-xl py-1.5 shadow-lg" style={dropdownStyle}>
              {[
                { label: "Mark weekends", hint: "Highlight Sat & Sun columns", active: markWeekends, toggle: () => { onMarkWeekendsChange(!markWeekends); if (!markWeekends && excludeWeekends) onExcludeWeekendsChange(false); } },
                { label: "Exclude weekends", hint: "Hide Sat & Sun from chart", active: excludeWeekends, toggle: () => { onExcludeWeekendsChange(!excludeWeekends); if (!excludeWeekends) onMarkWeekendsChange(false); } },
              ].map((item, idx) => (
                <div key={idx}>
                  {idx > 0 && <div className="mx-3 border-t" style={dividerStyle} />}
                  <button onClick={item.toggle} className="flex w-full items-center gap-3 px-3 py-2 text-sm transition-colors" style={menuItemStyle} onMouseEnter={hoverIn} onMouseLeave={hoverOut}>
                    <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border-2 transition-colors ${item.active ? "border-blue-500 bg-blue-500" : "border-gray-300"}`}>
                      {item.active && <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                    </span>
                    <div className="text-left">
                      <div className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>{item.label}</div>
                      <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>{item.hint}</div>
                    </div>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Legend */}
      <div className="relative" ref={legendRef}>
        <button onClick={() => setLegendOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={legendOpen}
          className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors"
          style={legendOpen
            ? { border: "1px solid #93c5fd", background: "var(--nav-active-bg)", color: "var(--nav-active-text)" }
            : { border: "1px solid var(--border)", color: "var(--text-secondary)" }
          }
          onMouseEnter={e => { if (!legendOpen) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
          onMouseLeave={e => { if (!legendOpen) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
          </svg>
          Legend
          <svg className={`h-3 w-3 transition-transform flex-shrink-0 ${legendOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
          </svg>
        </button>

        {legendOpen && (
          <div role="dialog" className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-xl p-3 shadow-xl" style={dropdownStyle}>
            <div className="text-[10px] font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--text-muted)" }}>Jenis Izin</div>
            <div className="grid grid-cols-2 gap-1.5 mb-3">
              {Object.entries(LEAVE_COLORS).map(([key, c]) => (
                <div key={key} className="flex items-center gap-1.5">
                  <span className="h-4 w-4 flex-shrink-0 rounded border" style={{ backgroundColor: c.bg, borderColor: c.border, backgroundImage: "repeating-linear-gradient(135deg, transparent 0 2px, rgba(255,255,255,0.5) 2px 4px)" }} />
                  <span className="text-[11px] truncate" style={{ color: "var(--text-secondary)" }}>{c.label}</span>
                </div>
              ))}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--text-muted)" }}>Jenis Assignment</div>
            <div className="grid grid-cols-2 gap-1.5 mb-3">
              {Object.entries(ASSIGNMENT_COLORS).map(([key, c]) => (
                <div key={key} className="flex items-center gap-1.5">
                  <span className="h-4 w-4 flex-shrink-0 rounded border" style={{ backgroundColor: c.bg, borderColor: c.border }} />
                  <span className="text-[11px] truncate" style={{ color: "var(--text-secondary)" }}>
                    {key === "DAY_OFF" ? "Day Off" : key === "PROJEKTPLANUNG" ? "Projektplanung" : key.replace(/_/g, " ").toLowerCase()}
                  </span>
                </div>
              ))}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--text-muted)" }}>Pola &amp; Indikator</div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="h-4 w-8 rounded border border-dashed" style={{ borderColor: "var(--text-muted)", background: "var(--bg-subtle)" }} />
                <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>Garis putus — izin setengah hari</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-4 w-8 rounded border" style={{ borderColor: "var(--border)", backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, rgba(100,100,100,0.3) 3px 6px)" }} />
                <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>Garis miring — tidak bekerja</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-4 w-8 rounded ring-2 ring-red-400" style={{ background: "var(--bg-elevated)" }} />
                <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>Cincin merah — konflik assignment</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex items-center gap-1.5 ml-1">
        <svg className="h-3.5 w-3.5 flex-shrink-0" style={{ color: "var(--text-muted)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 01-.659 1.591l-5.432 5.432a2.25 2.25 0 00-.659 1.591v2.927a2.25 2.25 0 01-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 00-.659-1.591L3.659 7.409A2.25 2.25 0 013 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0112 3z" />
        </svg>

        {[
          { value: filterEmployeeId, onChange: onFilterEmployeeChange, placeholder: "All Employees", options: employees.map(e => ({ value: e.id, label: e.name })) },
          { value: filterProjectId, onChange: onFilterProjectChange, placeholder: "All Projects", options: projects.map(p => ({ value: p.id, label: projectDisplayName(p) })) },
        ].map(({ value, onChange, placeholder, options }, idx) => (
          <div key={idx} className="relative">
            <select
              value={value}
              onChange={(e) => onChange(e.target.value)}
              className="h-7 rounded-md pr-6 pl-2.5 text-xs appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-colors"
              style={value
                ? { border: "1px solid #93c5fd", background: "var(--nav-active-bg)", color: "var(--nav-active-text)", fontWeight: "500" }
                : { border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }
              }
            >
              <option value="">{placeholder}</option>
              {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <div className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">
              <svg className="h-3 w-3" style={{ color: value ? "#3b82f6" : "var(--text-muted)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </div>
          </div>
        ))}

        {hasActiveFilters && (
          <button
            onClick={() => { onFilterEmployeeChange(""); onFilterProjectChange(""); }}
            className="flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium transition-colors"
            style={{ color: "var(--text-muted)" }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "color-mix(in srgb, #ef4444 12%, var(--bg-elevated))"; (e.currentTarget as HTMLButtonElement).style.color = "#dc2626"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)"; }}
          >
            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
            Clear
          </button>
        )}
      </div>

      <div className="flex-1" />

      {/* Plan Tim (Staffing) — pilih project lalu buka panel */}
      <div className="relative mr-1.5" ref={staffMenuRef}>
        <button onClick={() => setStaffMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={staffMenuOpen}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors"
          style={staffMenuOpen
            ? { border: "1px solid #93c5fd", background: "var(--nav-active-bg)", color: "var(--nav-active-text)" }
            : { border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)" }}
          onMouseEnter={(e) => { if (!staffMenuOpen) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
          onMouseLeave={(e) => { if (!staffMenuOpen) (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
          title="Rencanakan tim & distribusi kolom untuk sebuah project"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 19v-2a3 3 0 013-3M20 19v-2a3 3 0 00-3-3M9 9a3 3 0 106 0 3 3 0 00-6 0z" />
          </svg>
          Plan Tim
          <svg className={`h-3 w-3 transition-transform ${staffMenuOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
          </svg>
        </button>

        {staffMenuOpen && (
          <div role="menu" className="absolute right-0 top-full mt-1.5 z-50 w-72 max-h-80 overflow-auto rounded-xl py-1 shadow-xl" style={dropdownStyle}>
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
              Pilih project untuk staffing
            </div>
            {staffingProjects.length === 0 && (
              <div className="px-3 py-3 text-xs" style={{ color: "var(--text-muted)" }}>
                Belum ada project Planning (status READY / On Process).
              </div>
            )}
            {staffingProjects.map((p) => (
              <button key={p.id} role="menuitem"
                onClick={() => { setStaffMenuOpen(false); onPlanStaffing(p.auftragId as string, projectDisplayName(p)); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={hoverIn} onMouseLeave={hoverOut}
              >
                <span className="h-2 w-2 rounded-full shrink-0" style={{ background: p.color || "#3b82f6" }} />
                <span className="truncate">{projectDisplayName(p)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Add split-button */}
      <div ref={addMenuRef} className="relative flex items-stretch">
        <button onClick={onAddAssignment}
          className="flex items-center gap-1.5 h-8 rounded-l-lg bg-blue-600 pl-3 pr-3 text-xs font-semibold text-white hover:bg-blue-700 active:bg-blue-800 transition-colors whitespace-nowrap"
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          New Assignment
        </button>
        <button onClick={() => setAddMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={addMenuOpen}
          className={`flex h-8 w-7 items-center justify-center rounded-r-lg border-l border-blue-500/60 bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800 transition-colors ${addMenuOpen ? "bg-blue-700" : ""}`}
        >
          <svg className={`h-3.5 w-3.5 transition-transform ${addMenuOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
          </svg>
        </button>

        {addMenuOpen && (
          <div role="menu" className="absolute right-0 top-full mt-1.5 z-50 w-60 overflow-hidden rounded-xl py-1 shadow-xl" style={dropdownStyle}>
            <button role="menuitem" onClick={() => { setAddMenuOpen(false); onAddAssignment(); }}
              className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
            >
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-blue-600 text-white">
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>New Assignment</div>
                <div className="text-[10px] leading-tight mt-0.5" style={{ color: "var(--text-muted)" }}>Tugaskan karyawan ke proyek</div>
              </div>
            </button>

            <div className="mx-3 my-0.5 border-t" style={dividerStyle} />

            <button role="menuitem" onClick={() => { setAddMenuOpen(false); onAddLeave(); }}
              className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
            >
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-amber-500 text-white">
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>Add Izin / Leave</div>
                <div className="text-[10px] leading-tight mt-0.5" style={{ color: "var(--text-muted)" }}>Full day, setengah hari, atau per jam</div>
              </div>
            </button>

            <div className="mx-3 my-0.5 border-t" style={dividerStyle} />

            <button role="menuitem" onClick={() => { setAddMenuOpen(false); onGenerateFromOnProcess(); }}
              className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
            >
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-emerald-600 text-white">
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>Generate dari On Process</div>
                <div className="text-[10px] leading-tight mt-0.5" style={{ color: "var(--text-muted)" }}>Buat bar otomatis: To Customer − COLLUM (hari kerja)</div>
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
