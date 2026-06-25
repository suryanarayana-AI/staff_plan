"use client";

import type { Employee, LeaveWithEmployee } from "@/types";
import { computeRowYOffsets, computeLeaveUsage, LEAVE_QUOTAS, LEAVE_COLORS, FREE_RES_LANE_HEIGHT } from "@/lib/gantt-utils";
import { useMemo } from "react";

const VIRTUAL_BUFFER = 4;

/** Avatar: warna HSL deterministik dari nama — kontras di light & dark mode. */
function getAvatarStyle(name: string): { bg: string; text: string } {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  const h = Math.abs(hash) % 360;
  // bg: warna saturated sedang — cukup vivid di keduanya; text: putih selalu kontras.
  return { bg: `hsl(${h}, 52%, 46%)`, text: "#ffffff" };
}

function getInitials(name: string): string {
  return name.split(" ").slice(0, 2).map((n) => n[0] ?? "").join("").toUpperCase();
}

type Props = {
  employees: Employee[];
  leaves: LeaveWithEmployee[];
  rowHeights: number[];
  headerHeight: number;
  scrollTop: number;
  viewportHeight: number;
  onOpenHeatmap?: (employeeId: string) => void;
};

const QUOTA_BADGE_TYPES: { type: string; short: string }[] = [
  { type: "CUTI", short: "C" },
  { type: "SAKIT", short: "S" },
  { type: "IZIN_PRIBADI", short: "I" },
];

export default function GanttSidebar({
  employees, leaves, rowHeights, headerHeight, scrollTop, viewportHeight, onOpenHeatmap,
}: Props) {
  const year = new Date().getFullYear();
  const usageByEmp = useMemo(() => {
    const map: Record<string, Record<string, number>> = {};
    for (const emp of employees) map[emp.id] = computeLeaveUsage(emp.id, leaves, year);
    return map;
  }, [employees, leaves, year]);

  const yOffsets = useMemo(() => computeRowYOffsets(rowHeights), [rowHeights]);
  const totalHeight = rowHeights.reduce((s, h) => s + h, 0);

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
  const visibleEmployees = employees.slice(firstVisible, lastVisible + 1);

  return (
    <div style={{ height: headerHeight + totalHeight }}>
      {/* Header spacer — "Employee" (atas) + strip kosong (bawah) yang menjaga
          tinggi header tetap sejajar dengan lane jam-bebas di timeline header. */}
      <div style={{ height: headerHeight, background: "var(--bg-subtle)", borderBottom: "1px solid var(--border)" }}>
        <div className="px-3 flex items-end" style={{ height: headerHeight - FREE_RES_LANE_HEIGHT }}>
          <span
            className="pb-2 text-[10px] font-semibold uppercase tracking-widest"
            style={{ color: "var(--text-muted)" }}
          >
            Employee
          </span>
        </div>
        <div style={{ height: FREE_RES_LANE_HEIGHT, borderTop: "1px solid var(--border-subtle)" }} />
      </div> 

      <div style={{ height: totalHeight }}>
        {paddingTop > 0 && <div style={{ height: paddingTop }} />}
        {visibleEmployees.map((emp, vi) => {
          const i = firstVisible + vi;
          const avatarStyle = getAvatarStyle(emp.name);
          return (
            <div
              key={emp.id}
              className="group flex items-center gap-2.5 px-3 transition-colors"
              style={{ height: rowHeights[i], borderBottom: "1px solid var(--border-subtle)" }}
              onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--row-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = ""; }}
            >
              {/* Avatar */}
              <div
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                style={{ background: avatarStyle.bg, color: avatarStyle.text }}
              >
                {getInitials(emp.name)}
              </div>

              {/* Name + position + quota badges */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <div
                    className="text-xs font-semibold truncate leading-tight flex-1 min-w-0"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {emp.name}
                  </div>
                  {onOpenHeatmap && (
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); onOpenHeatmap(emp.id); }}
                      className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded opacity-0 group-hover:opacity-100 transition-opacity"
                      style={{ color: "var(--text-muted)" }}
                      onMouseEnter={e => {
                        (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)";
                        (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)";
                      }}
                      onMouseLeave={e => {
                        (e.currentTarget as HTMLButtonElement).style.background = "";
                        (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)";
                      }}
                      aria-label={`Buka heatmap izin ${emp.name}`}
                      title="Lihat heatmap izin setahun"
                    >
                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
                      </svg>
                    </button>
                  )}
                </div>
                {emp.position && (
                  <div
                    className="text-[10px] truncate leading-tight mt-0.5"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {emp.position}
                  </div>
                )}
                <div className="mt-1 flex gap-1 flex-wrap">
                  {QUOTA_BADGE_TYPES.map(({ type, short }) => {
                    const used = usageByEmp[emp.id]?.[type] ?? 0;
                    if (used < 0.25) return null;
                    const quota = LEAVE_QUOTAS[type] ?? 0;
                    const c = LEAVE_COLORS[type];
                    const over = used > quota;
                    return (
                      <span
                        key={type}
                        title={`${c.label}: ${used.toFixed(used % 1 ? 1 : 0)} / ${quota} hari (${year})`}
                        className={`inline-flex items-center gap-0.5 px-1 rounded-sm text-[9px] font-semibold tabular-nums leading-[14px] ${over ? "ring-1 ring-red-400" : ""}`}
                        style={{ backgroundColor: c.bg, color: c.text }}
                      >
                        {short}
                        <span className="opacity-80">{used.toFixed(used % 1 ? 1 : 0)}/{quota}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
        {paddingBottom > 0 && <div style={{ height: paddingBottom }} />}
      </div>
    </div>
  );
}
