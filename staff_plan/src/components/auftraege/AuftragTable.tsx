"use client";

/**
 * AuftragTable — TanStack Table v8 + TanStack Virtual v3
 *
 * Fitur:
 *  • Row virtualization — hanya render ~20 baris visible (performa O(1))
 *  • Grouped headers (colSpan/rowSpan) via TanStack column groups
 *  • Column pinning (sticky left: checkbox + auftragNr + projektname)
 *  • Sort state managed by TanStack (3-state cycle: asc → desc → none)
 *  • Column visibility managed by TanStack
 *  • Bulk select via checkbox column
 *  • Special cell renderers: auftragNr, datenToAsia, hoursTotal, dll
 *  • Dark mode via CSS variables
 */

import { useRef, useMemo, useCallback } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  createColumnHelper,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  type ColumnPinningState,
  type Row,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { format } from "date-fns";
import type { Auftrag } from "@/types";

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(d: string | null | undefined): string {
  if (!d) return "–";
  try { return format(new Date(d), "dd.MM.yy"); } catch { return "–"; }
}

function isOvertime(a: Auftrag)   { return a.hoursTotal > 0 && a.timeNeeded > a.hoursTotal; }
function isOverdate(a: Auftrag)   {
  if (!a.datenabgabe || !a.datenFromAsia) return false;
  return new Date(a.datenFromAsia) > new Date(a.datenabgabe);
}
function isMissedDeadline(a: Auftrag) {
  if (!a.datenToAsia || a.status !== "AUFTRAG") return false;
  const today = new Date(); today.setHours(0,0,0,0);
  return new Date(a.datenToAsia) < today;
}
function isDeadlineTomorrow(a: Auftrag) {
  if (!a.datenToAsia || a.status !== "AUFTRAG") return false;
  const today = new Date(); today.setHours(0,0,0,0);
  const dl = new Date(a.datenToAsia); dl.setHours(0,0,0,0);
  const diff = (dl.getTime() - today.getTime()) / 86400000;
  return diff >= 0 && diff <= 1;
}
function isPiLate(a: Auftrag) {
  if (!a.piUploadedAt || !a.datenToAsia) return false;
  return new Date(a.piUploadedAt) > new Date(a.datenToAsia);
}
function piLateDays(a: Auftrag): number {
  if (!a.piUploadedAt || !a.datenToAsia) return 0;
  return Math.ceil((new Date(a.piUploadedAt).getTime() - new Date(a.datenToAsia).getTime()) / 86400000);
}

// ── Props ─────────────────────────────────────────────────────────────────────

export type AuftragTableProps = {
  rows: Auftrag[];
  activeTab: string;
  sorting: SortingState;
  onSortingChange: (s: SortingState) => void;
  columnVisibility: VisibilityState;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onClearAll: () => void;
  selectedId: string | null;
  onRowClick: (id: string) => void;
  onRowContextMenu: (e: React.MouseEvent, a: Auftrag) => void;
  focusedId: string | null;
  savingId: string | null;
  density: "comfortable" | "compact";
};

// ── Column helper ─────────────────────────────────────────────────────────────

const ch = createColumnHelper<Auftrag>();

// ── Icon helpers ──────────────────────────────────────────────────────────────

function PdfIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
    </svg>
  );
}

function SortIndicator({ sorted }: { sorted: false | "asc" | "desc" }) {
  return (
    <span className={`ml-1 inline-flex flex-col leading-[0] transition-opacity ${sorted ? "opacity-100" : "opacity-30"}`}>
      <svg className={`h-2 w-2 ${sorted === "asc" ? "text-[#f5a524]" : "text-current"}`} viewBox="0 0 10 6" fill="currentColor">
        <path d="M5 0L10 6H0L5 0Z" />
      </svg>
      <svg className={`h-2 w-2 ${sorted === "desc" ? "text-[#f5a524]" : "text-current"}`} viewBox="0 0 10 6" fill="currentColor">
        <path d="M5 6L0 0H10L5 6Z" />
      </svg>
    </span>
  );
}

// ── Column definitions ────────────────────────────────────────────────────────

function buildColumns(
  activeTab: string,
  selectedIds: Set<string>,
  onToggleSelect: (id: string) => void,
  onSelectAll: (ids: string[]) => void,
  onClearAll: () => void,
  allRowIds: string[],
  savingId: string | null,
): ColumnDef<Auftrag, unknown>[] {
  const isDetail = activeTab !== "AUFTRAG";

  // Checkbox column (pinned left, no header group)
  const checkboxCol = ch.display({
    id: "_select",
    size: 40,
    enableSorting: false,
    header: () => (
      <input
        type="checkbox"
        checked={allRowIds.length > 0 && allRowIds.every((id) => selectedIds.has(id))}
        onChange={(e) => e.target.checked ? onSelectAll(allRowIds) : onClearAll()}
        className="cursor-pointer accent-blue-600"
        aria-label="Select all"
      />
    ),
    cell: ({ row }) => (
      <input
        type="checkbox"
        checked={selectedIds.has(row.original.id)}
        onChange={() => onToggleSelect(row.original.id)}
        onClick={(e) => e.stopPropagation()}
        className="cursor-pointer accent-blue-600"
        aria-label={`Pilih ${row.original.auftragNr}`}
      />
    ),
  });

  // auftragNr — pinned, special renderer
  const auftragNrCol = ch.accessor("auftragNr", {
    id: "auftragNr",
    header: "NO",
    size: 144,
    meta: { group: "PROJECT INFO" },
    cell: ({ row }) => {
      const a = row.original;
      const overtime = isOvertime(a);
      const missed = isMissedDeadline(a);
      const tomorrow = isDeadlineTomorrow(a);
      const piLate = isPiLate(a);
      const lateDays = piLateDays(a);
      const saving = savingId === a.id;
      return (
        <div className="flex items-center gap-2">
          {overtime  ? <span className="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse" title="Overtime" />
            : missed   ? <span className="h-2 w-2 shrink-0 rounded-full bg-red-400 animate-pulse" title="Deadline lewat" />
            : tomorrow ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-pulse" title="Deadline besok" />
            : piLate   ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" title={`PI terlambat ${lateDays}d`} />
            : <span className="h-2 w-2 shrink-0" />}
          <span className={`font-mono text-sm font-semibold ${saving ? "opacity-50" : ""}`} style={{ color: "var(--text-primary)" }}>
            {a.auftragNr}
          </span>
          {a.auftragPdfPath && (
            <a href={a.auftragPdfPath} target="_blank" rel="noreferrer" title="Auftrag PDF"
              onClick={(e) => e.stopPropagation()} className="hover:text-blue-500" style={{ color: "var(--text-disabled)" }}>
              <PdfIcon />
            </a>
          )}
          {a.projectInfoPdfPath && (
            <a href={a.projectInfoPdfPath} target="_blank" rel="noreferrer" title="Project Info PDF"
              onClick={(e) => e.stopPropagation()} className="text-violet-300 hover:text-violet-600">
              <PdfIcon />
            </a>
          )}
        </div>
      );
    },
  });

  // projektname — pinned
  const projektnameCol = ch.accessor("projektname", {
    id: "projektname",
    header: "NAMA PROYEK",
    size: 192,
    meta: { group: "PROJECT INFO" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v
        ? <span className="text-sm font-medium truncate block" style={{ color: "var(--text-primary)", maxWidth: 176 }} title={v}>{v}</span>
        : <span style={{ color: "var(--text-disabled)", fontWeight: "normal" }}>–</span>;
    },
  });

  // coordinator
  const coordinatorCol = ch.accessor("coordinator", {
    id: "coordinator",
    header: "KOORDINATOR",
    size: 170,
    meta: { group: "KOORDINATOR" },
    cell: ({ row }) => {
      const v = row.original.coordinator || row.original.projektleitung;
      return v
        ? <span className="text-sm truncate block" style={{ color: "var(--text-secondary)", maxWidth: 154 }} title={v}>{v}</span>
        : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // format
  const formatCol = ch.accessor("format", {
    id: "format",
    header: "FORMAT",
    size: 130,
    meta: { group: "ORDER" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // bereichsleitung
  const bereichsCol = ch.accessor("bereichsleitung", {
    id: "bereichsleitung",
    header: "BEREICHSLEITUNG",
    size: 160,
    meta: { group: "ORDER" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // video
  const videoCol = ch.accessor("video", {
    id: "video",
    header: "VIDEO",
    size: 70,
    meta: { group: "ORDER" },
    cell: ({ getValue }) => getValue()
      ? <span className="text-emerald-600 font-bold">✓</span>
      : <span style={{ color: "var(--text-disabled)" }}>–</span>,
  });

  // lod
  const lodCol = ch.accessor("lod", {
    id: "lod",
    header: "LOD",
    size: 60,
    meta: { group: "ORDER" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // datenToAsia — special late display
  const datenToAsiaCol = ch.accessor("datenToAsia", {
    id: "datenToAsia",
    header: "TO BALI",
    size: 95,
    meta: { group: "TO BALI" },
    cell: ({ row }) => {
      const a = row.original;
      if (!a.datenToAsia) return <span style={{ color: "var(--text-disabled)" }}>–</span>;
      const missed = isMissedDeadline(a);
      const tomorrow = isDeadlineTomorrow(a);
      const piLate = isPiLate(a);
      const lateDays = piLateDays(a);
      if (missed) return (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
          <span className="font-semibold text-red-600">{fmtDate(a.datenToAsia)}</span>
        </span>
      );
      if (tomorrow) return (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          <span className="font-semibold text-amber-600">{fmtDate(a.datenToAsia)}</span>
        </span>
      );
      if (piLate) return (
        <span className="inline-flex items-center gap-1">
          <span className="font-semibold text-amber-600">{fmtDate(a.datenToAsia)}</span>
          <span className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-700">+{lateDays}d</span>
        </span>
      );
      return <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{fmtDate(a.datenToAsia)}</span>;
    },
  });

  // datenFromAsia
  const datenFromAsiaCol = ch.accessor("datenFromAsia", {
    id: "datenFromAsia",
    header: "SEND",
    size: 80,
    meta: { group: "SEND" },
    cell: ({ getValue }) => {
      const v = getValue() as string | null;
      return v ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{fmtDate(v)}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // datenabgabe
  const datenabgabeCol = ch.accessor("datenabgabe", {
    id: "datenabgabe",
    header: "TO CUSTOMER",
    size: 110,
    meta: { group: "TO CUSTOMER" },
    cell: ({ getValue }) => {
      const v = getValue() as string | null;
      return v ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{fmtDate(v)}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // hoursTotal — OT/OD badges
  const hoursTotalCol = ch.accessor("hoursTotal", {
    id: "hoursTotal",
    header: "HOURS",
    size: 75,
    meta: { group: "HOURS" },
    cell: ({ row }) => {
      const a = row.original;
      const overtime = isOvertime(a);
      const overdateRow = isOverdate(a);
      return (
        <div className="flex flex-col items-end gap-0.5">
          <span className={`font-mono text-sm font-semibold ${overtime ? "text-red-600" : ""}`}
            style={!overtime ? { color: "var(--text-secondary)" } : {}}>
            {a.hoursTotal > 0 ? `${a.hoursTotal}h` : <span style={{ color: "var(--text-disabled)" }}>–</span>}
          </span>
          <div className="flex gap-1">
            {overtime && <span className="rounded text-[10px] font-bold leading-none px-1 py-0.5 bg-red-100 text-red-600">OT</span>}
            {isDetail && overdateRow && <span className="rounded text-[10px] font-bold leading-none px-1 py-0.5 bg-orange-100 text-orange-600">OD</span>}
          </div>
        </div>
      );
    },
  });

  // collum
  const collumCol = ch.accessor("collum", {
    id: "collum",
    header: "COLLUM",
    size: 80,
    meta: { group: "COLLUM" },
    cell: ({ getValue }) => {
      const v = getValue() as number;
      return v ? <span className="font-mono text-sm" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // timeNeeded
  const timeNeededCol = ch.accessor("timeNeeded", {
    id: "timeNeeded",
    header: "TIME NEEDED",
    size: 115,
    meta: { group: "TIME NEEDED" },
    cell: ({ getValue }) => {
      const v = getValue() as number;
      return v ? <span className="font-mono text-sm" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // kelebihan
  const kelebihanCol = ch.accessor("kelebihan", {
    id: "kelebihan",
    header: "KELEBIHAN",
    size: 100,
    meta: { group: "KELEBIHAN" },
    cell: ({ row }) => {
      const a = row.original;
      const sisa = a.hoursTotal - a.timeNeeded;
      if (a.hoursTotal === 0) return <span style={{ color: "var(--text-disabled)" }}>–</span>;
      const color = sisa < 0 ? "text-red-600 font-semibold" : sisa / a.hoursTotal < 0.1 ? "text-amber-600 font-semibold" : "text-emerald-600 font-semibold";
      return <span className={`font-mono text-sm ${color}`}>{sisa > 0 ? "+" : ""}{sisa}h</span>;
    },
  });

  // titelblat
  const titelblatCol = ch.accessor("titelblat", {
    id: "titelblat",
    header: "Titelblat",
    size: 95,
    meta: { group: "Titelblat" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // tanggalMulai
  const tanggalMulaiCol = ch.accessor("tanggalMulai", {
    id: "tanggalMulai",
    header: "Tanggal Mulai",
    size: 110,
    meta: { group: "Tanggal Mulai" },
    cell: ({ getValue }) => {
      const v = getValue() as string | null;
      return v ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{fmtDate(v)}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // postScript
  const postScriptCol = ch.accessor("postScript", {
    id: "postScript",
    header: "Post Script",
    size: 110,
    meta: { group: "Post Script" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs truncate block" style={{ color: "var(--text-secondary)", maxWidth: 94 }} title={v}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // coordinatorManual
  const coordManualCol = ch.accessor("coordinatorManual", {
    id: "coordinatorManual",
    header: "Koordinat Ex",
    size: 120,
    meta: { group: "Koordinat Ex" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // highlightInfo
  const highlightInfoCol = ch.accessor("highlightInfo", {
    id: "highlightInfo",
    header: "HIGHLIGHT INFO",
    size: 130,
    meta: { group: "HIGHLIGHT INFO" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? (
        <span className="inline-flex items-center gap-1 truncate rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-700" style={{ maxWidth: 114 }} title={v}>
          <svg className="h-2.5 w-2.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0-10.36L2.697 16.126c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0z" />
          </svg>
          <span className="truncate">{v}</span>
        </span>
      ) : <span style={{ color: "var(--text-disabled)" }} className="text-xs">–</span>;
    },
  });

  // Specialist columns (PROJECT_INFO+)
  const makeSpecialistCol = (key: keyof Auftrag, header: string, size: number) =>
    ch.accessor(key, {
      id: key as string,
      header,
      size,
      meta: { group: "Specialist" },
      cell: ({ getValue }) => {
        const v = getValue() as string;
        return v ? <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
      },
    });

  // overtimeNote / overdateNote
  const makeNoteCol = (key: keyof Auftrag, header: string, group: string, size: number) =>
    ch.accessor(key, {
      id: key as string,
      header,
      size,
      meta: { group },
      cell: ({ getValue }) => {
        const v = getValue() as string;
        return v ? <span className="text-xs truncate block" style={{ color: "var(--text-secondary)", maxWidth: size - 16 }} title={v}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
      },
    });

  // hotlink
  const hotlinkCol = ch.accessor("hotlink", {
    id: "hotlink",
    header: "Hotlink",
    size: 90,
    meta: { group: "Hotlink" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // ket
  const ketCol = ch.accessor("ket", {
    id: "ket",
    header: "keterangan",
    size: 220,
    meta: { group: "keterangan" },
    cell: ({ getValue }) => {
      const v = getValue() as string;
      return v ? <span className="text-xs truncate block" style={{ color: "var(--text-secondary)", maxWidth: 204 }} title={v}>{v}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // completedAt
  const completedAtCol = ch.accessor("completedAt", {
    id: "completedAt",
    header: "TANGGAL SELESAI",
    size: 110,
    meta: { group: "TANGGAL SELESAI" },
    cell: ({ getValue }) => {
      const v = getValue() as string | null;
      return v ? (
        <span className="inline-flex items-center gap-1 text-emerald-700">
          <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          {fmtDate(v)}
        </span>
      ) : <span style={{ color: "var(--text-disabled)" }}>–</span>;
    },
  });

  // ── Assemble per status ──────────────────────────────────────────────────
  const base = [
    checkboxCol, auftragNrCol, projektnameCol, coordinatorCol,
    formatCol, bereichsCol, videoCol, lodCol,
    datenToAsiaCol, datenFromAsiaCol, datenabgabeCol,
    hoursTotalCol, collumCol,
  ];

  if (activeTab === "AUFTRAG") {
    return [
      ...base,
      timeNeededCol, kelebihanCol, titelblatCol, tanggalMulaiCol,
      postScriptCol, coordManualCol, highlightInfoCol,
    ];
  }

  const detailCols = [
    ...base,
    makeNoteCol("overtimeNote", "Overtime", "Overtime", 100),
    makeNoteCol("overdateNote", "Overdate", "Overdate", 100),
    titelblatCol, tanggalMulaiCol, hotlinkCol,
    makeSpecialistCol("specialistAtap",     "Atap",          90),
    makeSpecialistCol("specialistFenster",  "Jendela/Pintu", 110),
    makeSpecialistCol("specialistUmgebung", "Umgebung",      110),
    makeSpecialistCol("specialistTangga",   "Tangga",        90),
    makeSpecialistCol("specialistStahl",    "Stahl",         90),
    makeSpecialistCol("specialistPipa",     "Pipa",          80),
    makeSpecialistCol("specialistLantai",   "Lantai",        90),
    ketCol,
  ];

  if (activeTab === "SELESAI") return [...detailCols, completedAtCol];
  return detailCols;
}
