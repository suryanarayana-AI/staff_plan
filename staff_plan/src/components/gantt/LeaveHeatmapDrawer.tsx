"use client";

import { useEffect, useMemo, useState } from "react";
import { format, getDaysInMonth } from "date-fns";
import type { Employee, LeaveWithEmployee } from "@/types";
import {
  LEAVE_COLORS, LEAVE_QUOTAS, computeLeaveUsage, FULL_WORKDAY_HOURS, leaveHours,
} from "@/lib/gantt-utils";

type Props = {
  employee: Employee;
  leaves: LeaveWithEmployee[];
  onClose: () => void;
};

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

const ALL_TYPES = ["CUTI", "SAKIT", "IZIN_PRIBADI", "DINAS_LUAR"] as const;

// HR heatmap: 12 rows (months) × 31 columns (days-of-month). Empty cells for
// months with < 31 days are rendered as disabled placeholders to preserve
// grid alignment. One leaf may appear on a single day; if multiple leaves
// intersect the same day (rare — server prevents overlap) we pick the
// highest-severity one (SAKIT > CUTI > IZIN_PRIBADI > DINAS_LUAR).
const TYPE_PRIORITY: Record<string, number> = {
  SAKIT: 3, CUTI: 2, IZIN_PRIBADI: 1, DINAS_LUAR: 0,
};

export default function LeaveHeatmapDrawer({ employee, leaves, onClose }: Props) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  // Index leaves by month/day for O(1) cell lookup
  const dayIndex = useMemo(() => {
    const map: Record<string, LeaveWithEmployee[]> = {};
    for (const l of leaves) {
      if (l.employeeId !== employee.id) continue;
      const d = new Date(l.date);
      if (d.getFullYear() !== year) continue;
      const key = `${d.getMonth()}-${d.getDate()}`;
      (map[key] ||= []).push(l);
    }
    return map;
  }, [leaves, employee.id, year]);

  const usage = useMemo(
    () => computeLeaveUsage(employee.id, leaves, year),
    [leaves, employee.id, year],
  );

  const totalHoursByType = useMemo(() => {
    const t: Record<string, number> = { CUTI: 0, SAKIT: 0, IZIN_PRIBADI: 0, DINAS_LUAR: 0 };
    for (const l of leaves) {
      if (l.employeeId !== employee.id) continue;
      if (l.status === "REJECTED") continue;
      const d = new Date(l.date);
      if (d.getFullYear() !== year) continue;
      t[l.leaveType] = (t[l.leaveType] || 0) + leaveHours(l.startMinute, l.endMinute);
    }
    return t;
  }, [leaves, employee.id, year]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Heatmap izin ${employee.name}`}
        className="relative z-10 flex h-full w-full max-w-2xl flex-col shadow-2xl"
        style={{ background: "var(--bg-elevated)", borderLeft: "1px solid var(--border)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
          <div>
            <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Heatmap Izin — {employee.name}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
              Distribusi izin sepanjang tahun untuk tinjauan HR
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ border: "1px solid var(--border)", background: "var(--bg-subtle)" }}>
              <button
                onClick={() => setYear((y) => y - 1)}
                className="flex h-7 w-7 items-center justify-center rounded transition-colors"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                aria-label="Tahun sebelumnya"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                </svg>
              </button>
              <span className="px-2 text-sm font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>{year}</span>
              <button
                onClick={() => setYear((y) => y + 1)}
                className="flex h-7 w-7 items-center justify-center rounded transition-colors"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                aria-label="Tahun berikutnya"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
              </button>
            </div>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors"
              style={{ color: "var(--text-muted)" }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)"; }}
              aria-label="Tutup"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-4 gap-2 px-5 py-3" style={{ borderBottom: "1px solid var(--border-subtle)", background: "var(--bg-subtle)" }}>
          {ALL_TYPES.map((t) => {
            const c = LEAVE_COLORS[t];
            const usedDays = usage[t] ?? 0;
            const quota = LEAVE_QUOTAS[t] ?? 0;
            const pct = quota > 0 ? Math.min(1, usedDays / quota) : 0;
            return (
              <div key={t} className="rounded-lg p-2" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.border }} />
                  <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    {c.label}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-lg font-bold tabular-nums" style={{ color: c.text }}>
                    {usedDays.toFixed(usedDays % 1 ? 1 : 0)}
                  </span>
                  <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                    / {quota || "—"} hari
                  </span>
                </div>
                <div className="mt-1.5 h-1 rounded-full overflow-hidden" style={{ background: "var(--bg-muted)" }}>
                  <div className="h-full rounded-full" style={{ backgroundColor: c.border, width: `${pct * 100}%` }} />
                </div>
                <div className="mt-1 text-[10px] tabular-nums" style={{ color: "var(--text-muted)" }}>
                  {totalHoursByType[t].toFixed(totalHoursByType[t] % 1 ? 1 : 0)}h total
                </div>
              </div>
            );
          })}
        </div>

        {/* Heatmap grid — 12 months × 31 days */}
        <div className="flex-1 overflow-auto px-5 py-4">
          <div className="inline-block">
            {/* Day-of-month header */}
            <div className="flex items-center gap-0.5 pl-10 mb-1">
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <div key={d} className="w-4 text-center text-[9px] font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
                  {d % 5 === 0 || d === 1 ? d : ""}
                </div>
              ))}
            </div>
            {MONTHS.map((m, mi) => {
              const daysInMonth = getDaysInMonth(new Date(year, mi, 1));
              return (
                <div key={mi} className="flex items-center gap-0.5 mb-0.5">
                  <div className="w-10 text-[10px] font-semibold pr-1 text-right" style={{ color: "var(--text-muted)" }}>
                    {m}
                  </div>
                  {Array.from({ length: 31 }, (_, di) => {
                    const day = di + 1;
                    const exists = day <= daysInMonth;
                    if (!exists) return <div key={di} className="h-4 w-4 rounded-[3px] bg-transparent" />;
                    const cellLeaves = dayIndex[`${mi}-${day}`] ?? [];
                    if (cellLeaves.length === 0) {
                      return (
                        <div
                          key={di}
                          className="h-4 w-4 rounded-[3px] hover:ring-1 hover:ring-gray-400 transition-all"
                          style={{ background: "var(--bg-muted)" }}
                          title={`${day} ${m} ${year} — Tidak ada izin`}
                        />
                      );
                    }
                    // Pick the highest-priority leave on this day
                    const dominant = cellLeaves.reduce((acc, l) =>
                      (TYPE_PRIORITY[l.leaveType] ?? 0) > (TYPE_PRIORITY[acc.leaveType] ?? 0) ? l : acc
                    );
                    const c = LEAVE_COLORS[dominant.leaveType] || LEAVE_COLORS.IZIN_PRIBADI;
                    const hrs = leaveHours(dominant.startMinute, dominant.endMinute);
                    const intensity = Math.min(1, hrs / FULL_WORKDAY_HOURS);
                    const isRejected = dominant.status === "REJECTED";
                    const isPending = dominant.status === "PENDING";
                    const tooltip = [
                      `${day} ${m} ${year}`,
                      `${c.label} · ${hrs.toFixed(hrs % 1 ? 1 : 0)}h`,
                      isRejected ? "Ditolak" : isPending ? "Menunggu persetujuan" : "Disetujui",
                      dominant.reason ? `— ${dominant.reason}` : "",
                    ].filter(Boolean).join("\n");
                    return (
                      <div
                        key={di}
                        className="h-4 w-4 rounded-[3px] hover:ring-1 hover:ring-gray-800 transition-all"
                        title={tooltip}
                        style={{
                          backgroundColor: c.border,
                          opacity: isRejected ? 0.25 : 0.35 + intensity * 0.65,
                          border: isPending ? `1px dashed ${c.text}` : undefined,
                        }}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Legend */}
          <div className="mt-6 space-y-2">
            <div className="flex items-center gap-3 text-[11px] flex-wrap" style={{ color: "var(--text-muted)" }}>
              <span className="font-semibold uppercase tracking-wide text-[10px]" style={{ color: "var(--text-muted)" }}>Jenis</span>
              {ALL_TYPES.map((t) => {
                const c = LEAVE_COLORS[t];
                return (
                  <span key={t} className="inline-flex items-center gap-1">
                    <span className="h-3 w-3 rounded-[3px]" style={{ backgroundColor: c.border }} />
                    {c.label}
                  </span>
                );
              })}
            </div>
            <div className="flex items-center gap-3 text-[11px] flex-wrap" style={{ color: "var(--text-muted)" }}>
              <span className="font-semibold uppercase tracking-wide text-[10px]" style={{ color: "var(--text-muted)" }}>Intensitas</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-[3px] bg-emerald-500" style={{ opacity: 0.35 }} />Partial
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-[3px] bg-emerald-500" style={{ opacity: 1 }} />Full day
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-[3px] border border-dashed border-amber-700" />Pending
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-[3px] bg-red-500" style={{ opacity: 0.25 }} />Rejected
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
