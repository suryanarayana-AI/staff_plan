"use client";

/**
 * DataTable — TanStack Table v8 + TanStack Virtual v3
 * Grouped 2-row header, sticky columns, sort 3-state, row virtualization,
 * bulk select, dark mode via CSS variables.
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

const DEFAULT_ROW_HEIGHT = 44;
const VIRTUALIZE_THRESHOLD = 80;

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
  density?: "comfortable" | "compact";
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
  const rh = rowHeight ?? (density === "compact" ? 30 : DEFAULT_ROW_HEIGHT);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shouldVirtualize = rows.length > VIRTUALIZE_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rh,
    overscan: 10,
  });

  // Jump-to-focus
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

  const HEADER_BG = "var(--bg-subtle)";
  const superCls = "border-b px-3 py-2 text-[10px] font-bold uppercase tracking-[0.08em]";
  const subCls = "border-b px-3 py-2 text-[11px] font-semibold";

  const thSticky = (id: string): React.CSSProperties =>
    stickyLeft[id] !== undefined
      ? { position: "sticky", left: stickyLeft[id], zIndex: 25, background: HEADER_BG }
      : {};

  function SortArrows({ id }: { id: string }) {
    const active = sort?.id === id;
    const dir = sort?.dir;
    return (
      <span className={`inline-flex flex-col leading-[0] transition-opacity ${active ? "opacity-100 text-[#f5a524]" : "opacity-40"}`}>
        <svg className={`h-2.5 w-2.5 ${active && dir === "asc" ? "text-[#f5a524]" : "text-current"}`} viewBox="0 0 10 6" fill="currentColor">
          <path d="M5 0L10 6H0L5 0Z" />
        </svg>
        <svg className={`h-2.5 w-2.5 ${active && dir === "desc" ? "text-[#f5a524]" : "text-current"}`} viewBox="0 0 10 6" fill="currentColor">
          <path d="M5 6L0 0H10L5 6Z" />
        </svg>
      </span>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="h-full overflow-auto" ref={scrollRef}>
      <table
        className={`w-full ${density === "compact" ? "[&_tbody_td]:!py-1" : ""}`}
        style={{ borderCollapse: "separate", borderSpacing: 0, width: "max-content", minWidth: "100%" }}
      >
        {/* ── THEAD ── */}
        <thead className="sticky top-0 z-10" style={{ background: HEADER_BG }}>
          {grouped ? (
            <>
              {/* Super-header row */}
              <tr style={{ background: HEADER_BG }}>
                {selectable && (
                  <th rowSpan={2} className="border-b px-3 align-middle"
                    style={{ borderColor: "var(--border)", background: HEADER_BG, width: 40, minWidth: 40, maxWidth: 40, position: "sticky", left: 0, zIndex: 25 }}>
                    <input type="checkbox" checked={allSelected}
                      onChange={(e) => onToggleSelectAll?.(e.target.checked)}
                      className="cursor-pointer accent-[#f5a524]" aria-label="Select all" />
                  </th>
                )}
                {groupSpans.map((gs) => {
                  const col = columns.find((c) => c.id === gs.firstId);
                  const sortableHere = gs.mergeVertically && (col?.sortable ?? false);
                  const isSorted = sort?.id === gs.firstId;
                  return (
                    <th key={gs.firstId} colSpan={gs.span} rowSpan={gs.mergeVertically ? 2 : 1}
                      onClick={sortableHere ? () => handleSort(gs.firstId) : undefined}
                      className={`${superCls} ${gs.mergeVertically ? "text-center align-middle" : "text-left"} ${sortableHere ? "cursor-pointer" : ""}`}
                      style={{ borderColor: "var(--border)", color: isSorted ? "#f5a524" : "var(--text-secondary)", ...thSticky(gs.firstId) }}>
                      <span className="inline-flex items-center gap-1">
                        {gs.group}
                        {sortableHere && <SortArrows id={gs.firstId} />}
                      </span>
                    </th>
                  );
                })}
              </tr>
              {/* Sub-header row */}
              <tr style={{ background: HEADER_BG }}>
                {columns.filter((c) => !mergedIds.has(c.id)).map((col) => {
                  const isSorted = sort?.id === col.id;
                  return (
                    <th key={col.id}
                      onClick={col.sortable ? () => handleSort(col.id) : undefined}
                      className={`${subCls} text-left ${col.sortable ? "cursor-pointer" : ""}`}
                      style={{ borderColor: "var(--border)", background: HEADER_BG, color: isSorted ? "#f5a524" : "var(--text-secondary)", width: col.width, minWidth: col.width, maxWidth: col.width, ...thSticky(col.id) }}>
                      <span className="inline-flex items-center gap-1">
                        {col.header || col.group}
                        {col.sortable && <SortArrows id={col.id} />}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </>
          ) : (
            <tr style={{ background: HEADER_BG }}>
              {selectable && (
                <th className="border-b px-3 py-3 align-middle" style={{ borderColor: "var(--border)", width: 40 }}>
                  <input type="checkbox" checked={allSelected}
                    onChange={(e) => onToggleSelectAll?.(e.target.checked)}
                    className="cursor-pointer accent-[#f5a524]" aria-label="Select all" />
                </th>
              )}
              {columns.map((col) => {
                const isSorted = sort?.id === col.id;
                return (
                  <th key={col.id}
                    onClick={col.sortable ? () => handleSort(col.id) : undefined}
                    className={`px-4 py-3 text-xs font-semibold uppercase ${col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left"} ${col.sortable ? "cursor-pointer" : ""}`}
                    style={{ borderBottom: "1px solid var(--border)", color: isSorted ? "#f5a524" : "var(--text-muted)", width: col.width, ...thSticky(col.id) }}>
                    <span className="inline-flex items-center gap-1">
                      {col.header}
                      {col.sortable && <SortArrows id={col.id} />}
                    </span>
                  </th>
                );
              })}
            </tr>
          )}
        </thead>

        {/* ── TBODY ── */}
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
            const bg = rowBackground?.(row, idx);
            const isSel = !!selectedIds?.has(id);

            const stickyTd = (left: number): React.CSSProperties => ({
              position: "sticky",
              left,
              zIndex: 5,
              background: bg ?? "var(--bg-elevated)",
            });

            return (
              <tr
                key={id}
                data-row-id={id}
                {...(rowAttrs?.(row) ?? {})}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, row) : undefined}
                style={bg ? { backgroundColor: bg } : undefined}
                className={`${onRowClick ? "cursor-pointer" : ""} transition-colors ${rowClassName?.(row, idx) ?? ""}`}
              >
                {selectable && (
                  <td
                    className="border-r border-t px-3 py-3 text-center"
                    style={{ borderColor: "var(--border)", width: 40, minWidth: 40, maxWidth: 40, ...stickyTd(0) }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => onToggleSelect?.(id)}
                      className="cursor-pointer accent-[#f5a524]"
                      aria-label={`Pilih ${id}`}
                    />
                  </td>
                )}
                {r.getVisibleCells().map((cell) => {
                  const col = columns.find((c) => c.id === cell.column.id);
                  if (!col) return null;
                  const sticky = col.pin && stickyLeft[col.id] !== undefined;
                  const base: React.CSSProperties = sticky
                    ? { borderColor: "var(--border)", width: col.width, minWidth: col.width, maxWidth: col.width, ...stickyTd(stickyLeft[col.id]) }
                    : { width: col.width, minWidth: col.width, maxWidth: col.width };
                  const cls = sticky ? "border-r border-t " : "";
                  const align = col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                  return (
                    <td key={cell.id} className={`${cls}px-4 py-3 ${align}`} style={base}>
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
