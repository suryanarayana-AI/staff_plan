"use client";

/**
 * DataTable — TanStack Table v8 + TanStack Virtual v3
 *
 * Desain: Linear/Notion-style data table
 *  • Header super-group: background accent subtle, border-bottom tebal
 *  • Header sub-column: background lebih terang, typography medium
 *  • Rows: border hanya horizontal, hover smooth, no vertical grid lines
 *  • Sticky columns: shadow separator di sisi kanan
 *  • Sort: chevron modern, warna accent saat aktif
 *  • Spacing: padding konsisten, row height nyaman
 */

import { useEffect, useMemo, useRef } from "react";
import type React from "react";
import {
  useReactTable, getCoreRowModel, getSortedRowModel, flexRender,
  type ColumnDef, type SortingState, type SortingFn,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";

export type DTColumn<T> = {
  id: string;
  header: string;
  group?: string;
  width?: number;
  pin?: boolean;
  align?: "left" | "center" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => string | number | Date | null | undefined;
  cell: (row: T) => React.ReactNode;
};

export type SortState = { id: string; dir: "asc" | "desc" } | null;

const VIRTUALIZE_THRESHOLD = 80;
const DEFAULT_COL_WIDTH = 100;  // webapp DEFAULT_COL_WIDTH_PX

// Metrik ukuran PERSIS webapp ProjectTable (TableViewControls.DENSITY_CONFIG +
// ROW_HEIGHT_BY_DENSITY). 3 mode density. py = padding vertikal sel data;
// rowH = estimasi tinggi baris (px) untuk virtualisasi.
export type Density = "compact" | "comfortable" | "spacious";
const DENSITY_PY: Record<Density, string> = {
  compact: "4px", comfortable: "8px", spacious: "14px",   // py-1 / py-2 / py-3.5
};
const DENSITY_ROW_H: Record<Density, number> = {
  compact: 26, comfortable: 34, spacious: 46,
};
// Padding horizontal sel data & header = px-3 (webapp ProjectTable).
const CELL_PX = "12px";
const HEADER_PX = "12px";
const HEADER_H = 30;            // h-[30px]
const HEADER_FONT = "0.625rem"; // text-[10px]

function emptiesLast(va: unknown, vb: unknown): number | null {
  const ea = va === null || va === undefined || va === "";
  const eb = vb === null || vb === undefined || vb === "";
  if (ea && eb) return 0;
  if (ea) return 1;
  if (eb) return -1;
  return null;
}

type GroupSpan = { group: string; span: number; firstId: string; mergeVertically: boolean };
function buildGroups<T>(cols: DTColumn<T>[]): GroupSpan[] {
  const spans: GroupSpan[] = [];
  for (const c of cols) {
    const g = c.group || c.header || c.id;
    const last = spans.at(-1);
    if (last && last.group === g && c.group) last.span += 1;
    else spans.push({ group: g, span: 1, firstId: c.id, mergeVertically: false });
  }
  for (const gs of spans) {
    if (gs.span === 1) {
      const col = cols.find((c) => c.id === gs.firstId);
      gs.mergeVertically = !col?.header;
    }
  }
  return spans;
}

export default function DataTable<T>({
  data, columns, rowKey,
  sort = null, onSortChange,
  selectable = false, selectedIds, onToggleSelect, onToggleSelectAll,
  rowBackground, rowClassName, onRowClick, onRowContextMenu, rowAttrs,
  density = "comfortable", rowHeight, emptyState, stickyLeftBase = 0, focusId,
}: {
  data: T[];
  columns: DTColumn<T>[];
  rowKey: (row: T) => string;
  sort?: SortState;
  onSortChange?: (next: SortState) => void;
  selectable?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onToggleSelectAll?: (checked: boolean) => void;
  rowBackground?: (row: T, index: number) => string | undefined;
  rowClassName?: (row: T, index: number) => string;
  onRowClick?: (row: T) => void;
  onRowContextMenu?: (e: React.MouseEvent, row: T) => void;
  rowAttrs?: (row: T) => Record<string, string>;
  density?: Density;
  rowHeight?: number;
  emptyState?: React.ReactNode;
  stickyLeftBase?: number;
  focusId?: string | null;
}) {
  // ── Column defs ────────────────────────────────────────────────────────────
  const tableColumns = useMemo<ColumnDef<T>[]>(() => {
    return columns.map((col) => {
      const sortingFn: SortingFn<T> = (a, b, colId) => {
        const va = a.getValue(colId) as unknown;
        const vb = b.getValue(colId) as unknown;
        const e = emptiesLast(va, vb);
        if (e !== null) return e;
        if (va instanceof Date || vb instanceof Date) {
          return new Date(va as Date).getTime() - new Date(vb as Date).getTime();
        }
        if (typeof va === "number" && typeof vb === "number") return va - vb;
        return String(va).localeCompare(String(vb), "id", { numeric: true, sensitivity: "base" });
      };
      return {
        id: col.id,
        accessorFn: (row: T) => (col.sortValue ? col.sortValue(row) : undefined),
        enableSorting: !!col.sortable,
        sortingFn,
        cell: (ctx) => col.cell(ctx.row.original),
      } satisfies ColumnDef<T>;
    });
  }, [columns]);

  const sorting: SortingState = useMemo(
    () => (sort ? [{ id: sort.id, desc: sort.dir === "desc" }] : []),
    [sort],
  );

  const table = useReactTable({
    data,
    columns: tableColumns,
    state: { sorting },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    enableSortingRemoval: true,
    manualSorting: false,
    getRowId: (row) => rowKey(row),
  });

  const rows = table.getSortedRowModel().rows;

  const handleSort = (id: string) => {
    if (!onSortChange) return;
    if (!sort || sort.id !== id) onSortChange({ id, dir: "asc" });
    else if (sort.dir === "asc") onSortChange({ id, dir: "desc" });
    else onSortChange(null);
  };

  // ── Virtualization ─────────────────────────────────────────────────────────
  const rh = rowHeight ?? DENSITY_ROW_H[density];
  const scrollRef = useRef<HTMLDivElement>(null);
  const shouldVirtualize = rows.length > VIRTUALIZE_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rh,
    overscan: 10,
  });

  useEffect(() => {
    if (!focusId) return;
    const idx = rows.findIndex((r) => r.id === focusId);
    if (idx < 0) return;
    if (shouldVirtualize) {
      virtualizer.scrollToIndex(idx, { align: "center" });
    } else {
      const raf = requestAnimationFrame(() => {
        scrollRef.current
          ?.querySelector<HTMLElement>(`[data-row-id="${focusId}"]`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return () => cancelAnimationFrame(raf);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, rows.length, shouldVirtualize]);

  const vItems = shouldVirtualize ? virtualizer.getVirtualItems() : [];
  const totalVirtualSize = shouldVirtualize ? virtualizer.getTotalSize() : 0;
  const padTop = shouldVirtualize && vItems.length > 0 ? vItems[0].start : 0;
  const padBottom = shouldVirtualize && vItems.length > 0 ? totalVirtualSize - vItems[vItems.length - 1].end : 0;

  // ── Sticky offsets ─────────────────────────────────────────────────────────
  const stickyLeft = useMemo(() => {
    const map: Record<string, number> = {};
    let acc = stickyLeftBase;
    for (const c of columns) {
      if (c.pin) { map[c.id] = acc; acc += c.width ?? 100; }
    }
    return map;
  }, [columns, stickyLeftBase]);

  // Last pinned column id — gets the shadow separator
  const lastPinnedId = useMemo(() => {
    const pinned = columns.filter((c) => c.pin);
    return pinned.length > 0 ? pinned[pinned.length - 1].id : null;
  }, [columns]);

  const grouped = useMemo(() => columns.some((c) => c.group), [columns]);
  const groupSpans = useMemo(() => (grouped ? buildGroups(columns) : []), [grouped, columns]);
  const mergedIds = useMemo(
    () => new Set(groupSpans.filter((g) => g.mergeVertically).map((g) => g.firstId)),
    [groupSpans],
  );
  const totalCols = columns.length + (selectable ? 1 : 0);

  const allSelected = useMemo(
    () => selectable && rows.length > 0 && !!selectedIds && rows.every((r) => selectedIds.has(r.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectable, rows.length, selectedIds],
  );

  // ── Design tokens ──────────────────────────────────────────────────────────
  // Header bg: default ada gradasi (super lebih gelap dari sub). Konsumen bisa
  // override jadi 1 warna lewat --dt-header-bg (mis. Aufträge → var(--card)
  // putih, mengikuti webapp ProjectTable).
  const SUPER_BG = "var(--dt-header-bg, var(--bg-muted))";
  const SUB_BG = "var(--dt-header-bg, var(--bg-subtle))";

  // Sticky column shadow — separator visual antara frozen dan scrollable
  const stickyColShadow = "4px 0 8px -2px rgba(0,0,0,0.08)";

  function thStickyStyle(id: string, bg: string): React.CSSProperties {
    const isSticky = stickyLeft[id] !== undefined;
    const isLast = id === lastPinnedId;
    if (!isSticky) return {};
    return {
      position: "sticky",
      left: stickyLeft[id],
      zIndex: 25,
      background: bg,
      ...(isLast ? { boxShadow: stickyColShadow } : {}),
    };
  }

  function tdStickyStyle(id: string, bg: string): React.CSSProperties {
    const isSticky = stickyLeft[id] !== undefined;
    const isLast = id === lastPinnedId;
    if (!isSticky) return {};
    return {
      position: "sticky",
      left: stickyLeft[id],
      zIndex: 4,
      background: bg,
      ...(isLast ? { boxShadow: stickyColShadow } : {}),
    };
  }

  // Sort indicator — chevron style
  function SortChevron({ id }: { id: string }) {
    const active = sort?.id === id;
    const dir = sort?.dir;
    if (!active) {
      return (
        <svg className="h-3.5 w-3.5 opacity-25 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 15L12 18.75 15.75 15m-7.5-6L12 5.25 15.75 9" />
        </svg>
      );
    }
    return dir === "asc" ? (
      <svg className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--nav-active-text)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
      </svg>
    ) : (
      <svg className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--nav-active-text)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
      </svg>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="h-full overflow-auto" ref={scrollRef}>
      <table
        style={{
          borderCollapse: "separate",
          borderSpacing: 0,
          width: "max-content",
          minWidth: "100%",
          fontSize: "0.75rem", // text-xs base (webapp ProjectTable)
          tableLayout: "fixed", // webapp: lebar kolom = <col> (authoritative, bukan konten)
        }}
      >
        {/* Colgroup — lebar kolom eksplisit (PERSIS webapp ProjectTable).
            Dengan table-layout:fixed, browser pakai width <col> sebagai
            authoritative, jadi lebar kolom konsisten & sticky-offset tepat. */}
        <colgroup>
          {selectable && <col style={{ width: 40 }} />}
          {columns.map((c) => (
            <col key={c.id} style={{ width: c.width ?? DEFAULT_COL_WIDTH }} />
          ))}
        </colgroup>
        {/* ════════════════════════════════════════════════════════════════
            THEAD — 2-row grouped header
            Row 1 (super): group labels, darker bg, thick bottom border
            Row 2 (sub):   column labels, sortable, lighter bg
        ════════════════════════════════════════════════════════════════ */}
        <thead className="sticky top-0 z-20">
          {grouped ? (
            <>
              {/* ── Row 1: Super-headers ── */}
              <tr>
                {/* Checkbox — spans 2 rows */}
                {selectable && (
                  <th
                    rowSpan={2}
                    style={{
                      background: SUPER_BG,
                      borderBottom: "2px solid var(--border)",
                      width: 40, minWidth: 40, maxWidth: 40,
                      position: "sticky", left: 0, zIndex: 26,
                      padding: "0 12px",
                      verticalAlign: "middle",
                      boxShadow: lastPinnedId ? undefined : stickyColShadow,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) => onToggleSelectAll?.(e.target.checked)}
                      className="cursor-pointer accent-blue-600"
                      aria-label="Select all"
                    />
                  </th>
                )}

                {groupSpans.map((gs) => {
                  const col = columns.find((c) => c.id === gs.firstId);
                  const sortableHere = gs.mergeVertically && (col?.sortable ?? false);
                  const isSorted = sort?.id === gs.firstId;
                  const stickyStyle = thStickyStyle(gs.firstId, SUPER_BG);
                  const isPin = stickyLeft[gs.firstId] !== undefined;

                  return (
                    <th
                      key={gs.firstId}
                      colSpan={gs.span}
                      rowSpan={gs.mergeVertically ? 2 : 1}
                      onClick={sortableHere ? () => handleSort(gs.firstId) : undefined}
                      style={{
                        background: SUPER_BG,
                        borderBottom: gs.mergeVertically ? "2px solid var(--border)" : "1px solid var(--border)",
                        borderRight: isPin ? undefined : "1px solid var(--border-subtle)",
                        color: isSorted ? "var(--nav-active-text)" : "var(--text-primary)",
                        height: HEADER_H,
                        fontSize: HEADER_FONT,
                        fontWeight: 500,
                        letterSpacing: "0.025em",
                        textTransform: "uppercase",
                        padding: `0 ${HEADER_PX}`,
                        textAlign: "center",
                        verticalAlign: "middle",
                        cursor: sortableHere ? "pointer" : "default",
                        whiteSpace: "nowrap",
                        ...stickyStyle,
                      }}
                    >
                      <span className="inline-flex items-center gap-1">
                        {gs.group}
                        {sortableHere && <SortChevron id={gs.firstId} />}
                      </span>
                    </th>
                  );
                })}
              </tr>

              {/* ── Row 2: Sub-headers ── */}
              <tr>
                {columns.filter((c) => !mergedIds.has(c.id)).map((col) => {
                  const isSorted = sort?.id === col.id;
                  const stickyStyle = thStickyStyle(col.id, SUB_BG);
                  return (
                    <th
                      key={col.id}
                      onClick={col.sortable ? () => handleSort(col.id) : undefined}
                      style={{
                        background: SUB_BG,
                        borderBottom: "2px solid var(--border)",
                        color: isSorted ? "var(--nav-active-text)" : "var(--text-secondary)",
                        height: HEADER_H,
                        fontSize: HEADER_FONT,
                        fontWeight: 400,
                        letterSpacing: "0.02em",
                        padding: `0 ${HEADER_PX}`,
                        textAlign: "left",
                        verticalAlign: "middle",
                        width: col.width,
                        minWidth: col.width,
                        maxWidth: col.width,
                        cursor: col.sortable ? "pointer" : "default",
                        whiteSpace: "nowrap",
                        userSelect: "none",
                        ...stickyStyle,
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {col.header || col.group}
                        {col.sortable && <SortChevron id={col.id} />}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </>
          ) : (
            /* ── Flat header (no groups) ── */
            <tr>
              {selectable && (
                <th style={{
                  background: SUB_BG,
                  borderBottom: "2px solid var(--border)",
                  width: 44, minWidth: 44, maxWidth: 44,
                  padding: "0 12px",
                  verticalAlign: "middle",
                }}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => onToggleSelectAll?.(e.target.checked)}
                    className="cursor-pointer accent-blue-600"
                    aria-label="Select all"
                  />
                </th>
              )}
              {columns.map((col) => {
                const isSorted = sort?.id === col.id;
                return (
                  <th
                    key={col.id}
                    onClick={col.sortable ? () => handleSort(col.id) : undefined}
                    style={{
                      background: SUB_BG,
                      borderBottom: "2px solid var(--border)",
                      color: isSorted ? "var(--nav-active-text)" : "var(--text-muted)",
                      height: HEADER_H,
                      fontSize: HEADER_FONT,
                      fontWeight: 500,
                      letterSpacing: "0.025em",
                      textTransform: "uppercase",
                      padding: `0 ${HEADER_PX}`,
                      textAlign: col.align === "right" ? "right" : col.align === "center" ? "center" : "left",
                      verticalAlign: "middle",
                      width: col.width,
                      cursor: col.sortable ? "pointer" : "default",
                      userSelect: "none",
                      whiteSpace: "nowrap",
                      ...thStickyStyle(col.id, SUB_BG),
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {col.header}
                      {col.sortable && <SortChevron id={col.id} />}
                    </span>
                  </th>
                );
              })}
            </tr>
          )}
        </thead>

        {/* ════════════════════════════════════════════════════════════════
            TBODY — virtualized rows
            • No vertical borders (cleaner, modern)
            • Thin horizontal separator only
            • Hover: subtle background shift
            • Sticky cells inherit row background
        ════════════════════════════════════════════════════════════════ */}
        <tbody>
          {padTop > 0 && (
            <tr aria-hidden="true">
              <td colSpan={totalCols} style={{ height: padTop, padding: 0, border: 0 }} />
            </tr>
          )}

          {(shouldVirtualize ? vItems.map((vi) => rows[vi.index]) : rows).map((r, i) => {
            if (!r) return null;
            const row = r.original;
            const idx = shouldVirtualize ? vItems[i].index : i;
            const id = r.id;
            const bg = rowBackground?.(row, idx) ?? (idx % 2 === 0 ? "var(--bg-elevated)" : "var(--bg-subtle)");
            const isSel = !!selectedIds?.has(id);
            const isFocus = id === focusId;
            const focusBorderTop    = undefined;
            const focusBorderBottom = undefined;

            return (
              <tr
                key={id}
                data-row-id={id}
                {...(rowAttrs?.(row) ?? {})}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, row) : undefined}
                style={{ backgroundColor: bg }}
                className={`group transition-colors duration-75 ${onRowClick ? "cursor-pointer" : ""} ${rowClassName?.(row, idx) ?? ""}`}
              >
                {/* Checkbox cell */}
                {selectable && (
                  <td
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: "sticky",
                      left: 0,
                      zIndex: 4,
                      background: bg,
                      width: 40, minWidth: 40, maxWidth: 40,
                      padding: "0 12px",
                      textAlign: "center",
                      borderBottom: focusBorderBottom ?? "1px solid var(--border-subtle)",
                      borderTop: focusBorderTop,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => onToggleSelect?.(id)}
                      className="cursor-pointer accent-blue-600"
                      aria-label={`Pilih ${id}`}
                    />
                  </td>
                )}

                {/* Data cells */}
                {r.getVisibleCells().map((cell) => {
                  const col = columns.find((c) => c.id === cell.column.id);
                  if (!col) return null;
                  const isPin = col.pin && stickyLeft[col.id] !== undefined;
                  const align = col.align === "right" ? "right" : col.align === "center" ? "center" : "left";
                  const padding = `${DENSITY_PY[density]} ${CELL_PX}`;

                  return (
                    <td
                      key={cell.id}
                      style={{
                        width: col.width,
                        minWidth: col.width,
                        maxWidth: col.width,
                        padding,
                        textAlign: align,
                        borderBottom: focusBorderBottom ?? "1px solid var(--border-subtle)",
                        borderTop: focusBorderTop,
                        overflow: "hidden",
                        ...(isPin ? tdStickyStyle(col.id, bg) : {}),
                      }}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            );
          })}

          {padBottom > 0 && (
            <tr aria-hidden="true">
              <td colSpan={totalCols} style={{ height: padBottom, padding: 0, border: 0 }} />
            </tr>
          )}
        </tbody>
      </table>

      {rows.length === 0 && emptyState}
    </div>
  );
}
