"use client";

import { useMemo } from "react";
import RadarChart from "./RadarChart";
import type { Employee, EmployeeSkillRating } from "@/types";
import {
  type CellKey, type DirtyEntry, type GroupDef, type FlatCol,
  getEmployeeSkillsForRadar, getEmployeeSkillsByCols, getCellValue,
  RATING_COLORS, LABEL_COLORS,
} from "@/lib/matrix-utils";

type Props = {
  employee: Employee;
  groups: GroupDef[];
  cols: FlatCol[];
  isAllTab: boolean;
  skillIdMap: Map<string, string>;
  ratings: Map<CellKey, EmployeeSkillRating>;
  dirty: Map<CellKey, DirtyEntry>;
  compareEmployee?: Employee | null;
  onClose: () => void;
};

export default function EmployeeSidebar({
  employee, groups, cols, isAllTab, skillIdMap, ratings, dirty, compareEmployee, onClose,
}: Props) {
  // ── Radar data (dual mode) ──────────────────────────────
  const chartData = useMemo(() => {
    if (isAllTab) {
      return getEmployeeSkillsForRadar(employee.id, groups, skillIdMap, ratings, dirty)
        .map((d) => ({ label: d.group, value: d.avgRating }));
    }
    return getEmployeeSkillsByCols(employee.id, cols, skillIdMap, ratings, dirty);
  }, [employee.id, groups, cols, isAllTab, skillIdMap, ratings, dirty]);

  const overlayData = useMemo(() => {
    if (!compareEmployee) return null;
    let data: { label: string; value: number }[];
    if (isAllTab) {
      data = getEmployeeSkillsForRadar(compareEmployee.id, groups, skillIdMap, ratings, dirty)
        .map((d) => ({ label: d.group, value: d.avgRating }));
    } else {
      data = getEmployeeSkillsByCols(compareEmployee.id, cols, skillIdMap, ratings, dirty);
    }
    return { data, color: "#F59E0B" };
  }, [compareEmployee, groups, cols, isAllTab, skillIdMap, ratings, dirty]);

  // ── Summary stats (scoped to active tab) ────────────────
  const totalSkills = cols.length;
  const filledSkills = cols.filter((col) => {
    const v = getCellValue(employee.id, col.skillName, skillIdMap, ratings, dirty);
    return v.rating > 0;
  }).length;

  const avgRating = useMemo(() => {
    let sum = 0, count = 0;
    for (const col of cols) {
      const v = getCellValue(employee.id, col.skillName, skillIdMap, ratings, dirty);
      if (v.rating > 0) { sum += Math.min(v.rating, 5); count++; }
    }
    return count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
  }, [employee.id, cols, skillIdMap, ratings, dirty]);

  const radarSize = chartData.length > 12 ? 310 : 280;

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex">
      {/* Backdrop */}
      <div className="flex-1" onClick={onClose} />

      {/* Panel */}
      <div className="w-[420px] shadow-xl flex flex-col overflow-hidden"
        style={{ background: "var(--bg-elevated)", borderLeft: "1px solid var(--border)" }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
          <div>
            <h3 className="text-lg font-bold text-primary">{employee.name}</h3>
            <p className="text-sm text-muted">{employee.position || "No position"}</p>
          </div>
          <button onClick={onClose} className="rounded-md p-1.5 transition-colors" style={{ color: "var(--text-muted)" }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)"; }}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Summary stats */}
          <div className="grid grid-cols-3 gap-3 px-5 py-4">
            <div className="rounded-lg px-3 py-2 text-center surface-subtle">
              <div className="text-lg font-bold text-primary">{avgRating}</div>
              <div className="text-[10px] text-muted">Avg. rating</div>
            </div>
            <div className="rounded-lg px-3 py-2 text-center surface-subtle">
              <div className="text-lg font-bold text-primary">{filledSkills}</div>
              <div className="text-[10px] text-muted">Skills rated</div>
            </div>
            <div className="rounded-lg px-3 py-2 text-center surface-subtle">
              <div className="text-lg font-bold text-blue-600">{totalSkills > 0 ? Math.round((filledSkills / totalSkills) * 100) : 0}%</div>
              <div className="text-[10px] text-muted">Coverage</div>
            </div>
          </div>

          {/* Radar chart */}
          <div className="px-5 pb-2">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">Skill profile</h4>
              <span className="text-[10px] text-muted">
                {isAllTab ? `${chartData.length} groups (averaged)` : `${chartData.length} skills`}
              </span>
            </div>
            <div className="flex justify-center rounded-lg p-3 surface-subtle">
              <RadarChart data={chartData} size={radarSize} overlay={overlayData} />
            </div>
            {compareEmployee && (
              <div className="flex items-center justify-center gap-4 mt-2 text-xs text-muted">
                <span className="flex items-center gap-1">
                  <span className="inline-block w-3 h-0.5 bg-blue-500 rounded" /> {employee.name}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-3 h-0.5 bg-amber-500 rounded" /> {compareEmployee.name}
                </span>
              </div>
            )}
          </div>

          {/* Skill details by group */}
          <div className="px-5 py-3">
            <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">Skills by group</h4>
            <div className="space-y-3">
              {groups.map((g) => {
                const groupCols = g.cols;
                const rated = groupCols.filter((c) =>
                  getCellValue(employee.id, c.skillName, skillIdMap, ratings, dirty).rating > 0
                ).length;
                return (
                  <div key={g.group} className="rounded-lg border-theme">
                    <div className="flex items-center justify-between px-3 py-2 rounded-t-lg"
                      style={{ backgroundColor: g.headerBg + "30" }}>
                      <span className="text-xs font-semibold text-secondary">
                        {g.group}{g.tag ? ` [${g.tag}]` : ""}
                      </span>
                      <span className="text-[10px] text-muted">{rated}/{groupCols.length}</span>
                    </div>
                    <div className="px-3 py-1.5 space-y-0.5">
                      {groupCols.map((col) => {
                        const val = getCellValue(employee.id, col.skillName, skillIdMap, ratings, dirty);
                        const compareVal = compareEmployee
                          ? getCellValue(compareEmployee.id, col.skillName, skillIdMap, ratings, dirty)
                          : null;
                        const colorInfo = val.label && LABEL_COLORS[val.label]
                          ? LABEL_COLORS[val.label]
                          : RATING_COLORS[Math.min(val.rating, 6)] || RATING_COLORS[0];
                        const compareColor = compareVal && (compareVal.label && LABEL_COLORS[compareVal.label]
                          ? LABEL_COLORS[compareVal.label]
                          : RATING_COLORS[Math.min(compareVal.rating, 6)] || RATING_COLORS[0]);
                        return (
                          <div key={col.skillName} className="flex items-center justify-between py-0.5">
                            <span className="text-xs text-secondary truncate flex-1 mr-2">{col.subLabel}</span>
                            <div className="flex items-center gap-1">
                              {val.rating > 0 || val.label ? (
                                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded text-[10px] font-bold px-1"
                                  style={{ backgroundColor: colorInfo.bg, color: colorInfo.text }}>
                                  {val.display}
                                </span>
                              ) : (
                                <span className="text-[10px] text-disabled">—</span>
                              )}
                              {compareVal && compareColor && (compareVal.rating > 0 || compareVal.label) && (
                                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded text-[10px] font-bold px-1 opacity-60 ring-1 ring-amber-300"
                                  style={{ backgroundColor: compareColor.bg, color: compareColor.text }}>
                                  {compareVal.display}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
