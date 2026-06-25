"use client";

import type { GanttConfig } from "@/types";
import { getHeaderDates, getMonthHeaders, isToday, isWeekend, HOUR_LABELS, FREE_RES_LANE_HEIGHT } from "@/lib/gantt-utils";
import { startOfWeek, addDays, format } from "date-fns";

type Props = { config: GanttConfig; freeByWeek: Record<string, number> };

export default function GanttHeader({ config, freeByWeek }: Props) {
  const months = getMonthHeaders(config);
  const dates = getHeaderDates(config);

  // Lane "Freie Ressourcen": kelompokkan kolom header (`dates`) per minggu (Senin).
  // Tiap sel minggu lebarnya = jumlah kolom hari minggu itu × dayWidth, lalu
  // dirender dengan flex yang SAMA seperti baris hari — jadi pasti menempati
  // rentang kolom identik dan angka bisa center pas di tengah minggunya.
  const weekCells: { key: string; cols: number; hours: number; label: string }[] = [];
  for (const d of dates) {
    const mon = startOfWeek(d.date, { weekStartsOn: 1 });
    const key = format(mon, "yyyy-MM-dd");
    const last = weekCells[weekCells.length - 1];
    if (last && last.key === key) {
      last.cols += 1;
    } else {
      weekCells.push({ key, cols: 1, hours: freeByWeek[key] ?? 0, label: `${format(mon, "dd.MM")}–${format(addDays(mon, 4), "dd.MM")}` });
    }
  }
  const isHour = config.viewMode === "hour";
  const hourColumnWidth = config.dayWidth / 9;

  return (
    <div
      className="sticky top-0 z-30"
      style={{ background: "var(--bg-sidebar)", borderBottom: "1px solid var(--border)" }}
    >
      {/* Month row */}
      <div className="relative h-8" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
        {months.map((month, i) => (
          <div
            key={i}
            className="absolute top-0 flex h-full items-center px-2 text-xs font-semibold"
            style={{
              left: month.x,
              width: month.width,
              borderRight: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            {month.label}
          </div>
        ))}
      </div>

      {/* Day/Week row */}
      <div className="relative h-8 flex">
        {dates.map((d, i) => {
          const weekend = (config.viewMode === "day" || isHour) && isWeekend(d.date);
          const marked = weekend && config.markWeekends;
          const today = isToday(d.date);

          let bg = "transparent";
          let color = "var(--text-secondary)";
          let fontWeight: React.CSSProperties["fontWeight"] = "normal";

          if (today) { bg = "var(--today-bg)"; color = "var(--nav-active-text)"; fontWeight = "bold"; }
          else if (marked) { bg = "var(--weekend-bg)"; color = "var(--text-muted)"; fontWeight = "500"; }
          // Weekend tanpa "Mark weekends": arsiran abu-abu netral tipis + label redup.
          else if (weekend) { bg = "var(--bg-subtle)"; color = "var(--text-muted)"; }

          return (
            <div
              key={i}
              className="flex flex-col items-center justify-center text-[10px] leading-tight"
              style={{
                width: config.dayWidth,
                minWidth: config.dayWidth,
                background: bg,
                color,
                fontWeight,
                borderRight: "1px solid var(--border-subtle)",
              }}
            >
              <span>{isHour ? `${d.label} ${d.subLabel}` : d.label}</span>
              {!isHour && <span className="text-[9px]">{d.subLabel}</span>}
            </div>
          );
        })}
      </div>

      {/* Hour row — only in hour view */}
      {isHour && (
        <div
          className="relative h-8 flex"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          {dates.map((d, i) => {
            const weekend = isWeekend(d.date);
            return (
              <div
                key={i}
                className="flex"
                style={{
                  width: config.dayWidth,
                  minWidth: config.dayWidth,
                  background: weekend ? (config.markWeekends ? "var(--weekend-bg)" : "var(--bg-subtle)") : "transparent",
                }}
              >
                {HOUR_LABELS.map((h, j) => (
                  <div
                    key={j}
                    className="flex items-center justify-center text-[9px] font-medium"
                    style={{
                      width: hourColumnWidth,
                      minWidth: hourColumnWidth,
                      borderRight: "1px solid var(--border-subtle)",
                      color: "var(--text-muted)",
                    }}
                  >
                    {h}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {/* Freie Ressourcen lane — jam bebas per minggu, flex sejajar kolom hari */}
      <div
        className="flex"
        style={{ height: FREE_RES_LANE_HEIGHT, borderTop: "1px solid var(--border-subtle)", background: "var(--bg-subtle)" }}
      >
        {weekCells.map((w) => (
          <div
            key={w.key}
            className="flex h-full items-center justify-center overflow-hidden"
            style={{
              width: w.cols * config.dayWidth,
              minWidth: w.cols * config.dayWidth,
              borderRight: "1px solid var(--border-subtle)",
            }}
            title={`Freie Ressourcen minggu ${w.label}: ${w.hours.toLocaleString("id-ID")} jam`}
          >
            <span
              className="text-[10px] font-semibold"
              style={{ color: w.hours > 0 ? "var(--accent)" : "var(--text-muted)" }}
            >
              {w.hours.toLocaleString("id-ID")} j
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
