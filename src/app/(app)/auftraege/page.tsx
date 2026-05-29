"use client";

import {
  useEffect, useState, useRef, useCallback, useMemo,
} from "react";
import { format } from "date-fns";
import ConfirmDialog from "@/components/ConfirmDialog";
import CommandPalette from "@/components/auftraege/CommandPalette";
import AuftragContextMenu, { type ContextMenuState } from "@/components/auftraege/AuftragContextMenu";
import AuftragSlideOver from "@/components/auftraege/AuftragSlideOver";
import TableFilters, { type AuftragFilterState, EMPTY_AUFTRAG_FILTERS } from "@/components/auftraege/TableFilters";
import { useRouter } from "next/navigation";
import type { Auftrag } from "@/types";
import {
  compareAuftrag,
  getDefaultSort,
  sortStorageKey,
} from "@/lib/auftragSort";
import { columnsForStatus, STICKY_KEYS, type Col } from "@/lib/auftragColumns";
import { copyRowsForExcel, type CopyRow } from "@/lib/clipboardCopy";
import ExtractModal from "@/components/auftraege/ExtractModal";
import {
  pushAction,
  performUndo,
  performRedo,
} from "@/lib/undoStore";
import UndoRedoButtons from "@/components/auftraege/UndoRedoButtons";

// ── Virtual scrolling constants (port webapp ProjectTable) ──────────────────────
// Estimasi tinggi baris per density (px). Sedikit conservative supaya buffer
// cukup; off-by-2px tidak break scroll. compact: py-1, comfortable: py-3.
const ROW_HEIGHT_BY_DENSITY: Record<"comfortable" | "compact", number> = {
  compact: 30,
  comfortable: 44,
};
// Di bawah threshold ini render semua native (overhead virtualisasi > benefit).
const VIRTUALIZE_THRESHOLD = 100;
// Buffer row di atas/bawah viewport supaya scroll smooth, tidak flash.
const VIRTUAL_BUFFER_ROWS = 8;

// ── Constants ──────────────────────────────────────────────────────────────────

// Kolom yang bisa di-toggle visibility (bulk select, auftragNr, datenToAsia,
// status, actions selalu tampil karena critical untuk navigasi/sort).
const TOGGLEABLE_COLS: { key: string; label: string; group: string }[] = [
  { key: "projektname",     label: "Project",     group: "PROJECT INFO" },
  { key: "coordinator",     label: "Coordinator", group: "KOORDINATOR" },
  { key: "bereichsleitung", label: "Bereichs",    group: "ORDER" },
  { key: "format",          label: "Format",      group: "ORDER" },
  { key: "hoursTotal",      label: "Hours",       group: "HOURS" },
  { key: "highlightInfo",   label: "Highlight",   group: "HIGHLIGHT INFO" },
  { key: "completedAt",     label: "Selesai",     group: "TANGGAL SELESAI" },
];

// Status workflow aligned dengan webapp (lihat webapp/web/src/lib/status.ts):
//   AUFTRAG → PROJECT_INFO → READY → ON_PROCESS → NILAI_STAFF → SELESAI
// Catatan: fitur arsip (AUFTRAG_INACTIVE) sudah dihapus — disamakan dengan
// webapp. Saat Project Info untuk projektId yang sama disimpan, baris Auftrag
// langsung DIHAPUS (lihat /api/auftraege POST + /upload-pi-pdf).
const TABS = [
  { key: "AUFTRAG",          label: "Auftrag"        },
  { key: "PROJECT_INFO",     label: "Project Info"   },
  { key: "READY",            label: "Project Ready"  },
  { key: "ON_PROCESS",       label: "On Process"     },
  { key: "NILAI_STAFF",      label: "Nilai Staff"    },
  { key: "SELESAI",          label: "Selesai"        },
] as const;

type TabKey = typeof TABS[number]["key"];

// Webapp-style ring badges (lihat webapp/web/src/app/page.tsx STATUS_COLOR).
// Border-only + text-color + transparent bg → terlihat ringan, sesuai design
// webapp. Hover state ditangani lewat opacity.
const STATUS_BADGE: Record<string, string> = {
  AUFTRAG:          "border border-blue-500/40 text-blue-600 bg-blue-500/5",
  PROJECT_INFO:     "border border-indigo-500/40 text-indigo-600 bg-indigo-500/5",
  READY:            "border border-amber-500/50 text-amber-700 bg-amber-500/5",
  ON_PROCESS:       "border border-violet-500/40 text-violet-600 bg-violet-500/5",
  NILAI_STAFF:      "border border-pink-500/40 text-pink-600 bg-pink-500/5",
  SELESAI:          "border border-emerald-500/40 text-emerald-700 bg-emerald-500/5",
};

const STATUS_LABEL: Record<string, string> = {
  AUFTRAG:          "Auftrag",
  PROJECT_INFO:     "Project Info",
  READY:            "Project Ready",
  ON_PROCESS:       "On Process",
  NILAI_STAFF:      "Nilai Staff",
  SELESAI:          "Selesai",
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtDate(d: string | null | undefined): string {
  if (!d) return "–";
  try { return format(new Date(d), "dd.MM.yy"); } catch { return "–"; }
}

function toInputDate(d: string | null | undefined): string {
  if (!d) return "";
  try { return format(new Date(d), "yyyy-MM-dd"); } catch { return ""; }
}

function isOvertime(a: Auftrag)   { return a.hoursTotal > 0 && a.timeNeeded > a.hoursTotal; }
function isOverdate(a: Auftrag)   {
  if (!a.datenabgabe || !a.datenFromAsia) return false;
  return new Date(a.datenFromAsia) > new Date(a.datenabgabe);
}
function isDeadlineTomorrow(a: Auftrag) {
  if (!a.datenToAsia || a.status !== "AUFTRAG") return false;
  const today = new Date(); today.setHours(0,0,0,0);
  const dl = new Date(a.datenToAsia); dl.setHours(0,0,0,0);
  const diff = (dl.getTime() - today.getTime()) / 86400000;
  return diff >= 0 && diff <= 1;
}
function isMissedDeadline(a: Auftrag) {
  if (!a.datenToAsia || a.status !== "AUFTRAG") return false;
  const today = new Date(); today.setHours(0,0,0,0);
  return new Date(a.datenToAsia) < today;
}
function isPiLate(a: Auftrag) {
  if (!a.piUploadedAt || !a.datenToAsia) return false;
  return new Date(a.piUploadedAt) > new Date(a.datenToAsia);
}
function piLateDays(a: Auftrag): number {
  if (!a.piUploadedAt || !a.datenToAsia) return 0;
  return Math.ceil((new Date(a.piUploadedAt).getTime() - new Date(a.datenToAsia).getTime()) / 86400000);
}
// Gabungan semua kondisi "telat" — dipakai filter "Hanya Late".
function isLateAny(a: Auftrag): boolean {
  return isOvertime(a) || isOverdate(a) || isMissedDeadline(a) || isDeadlineTomorrow(a) || isPiLate(a);
}

// ── Config-driven grouped header (replika webapp ProjectTable) ──────────────────
type GroupSpan = { group: string; span: number; mergeVertically: boolean; soleKey: string | null; firstKey: string };
function buildGroups(cols: Col[]): { groupSpans: GroupSpan[]; mergedKeys: Set<string> } {
  const groupSpans: GroupSpan[] = [];
  for (const col of cols) {
    const g = col.group || col.label;
    const last = groupSpans.at(-1);
    if (last?.group === g) { last.span += 1; last.soleKey = null; }
    else groupSpans.push({ group: g, span: 1, mergeVertically: false, soleKey: String(col.key), firstKey: String(col.key) });
  }
  // Single-col group dengan sub-label kosong → merge vertikal (super rowSpan=2).
  for (const gs of groupSpans) {
    if (gs.span === 1 && gs.soleKey) {
      const col = cols.find((c) => String(c.key) === gs.soleKey);
      gs.mergeVertically = !col?.label;
    }
  }
  const mergedKeys = new Set<string>();
  for (const gs of groupSpans) if (gs.mergeVertically && gs.soleKey) mergedKeys.add(gs.soleKey);
  return { groupSpans, mergedKeys };
}
// Sticky-left offset per kolom frozen (checkbox 40px → auftragNr 40 → projektname 184).
const STICKY_LEFT: Record<string, number> = { auftragNr: 40, projektname: 184 };
function kelebihanColor(budget: number, needed: number) {
  if (budget === 0) return "opacity-40";
  const sisa = budget - needed;
  if (sisa < 0) return "text-red-600 font-semibold";
  if (sisa / budget < 0.1) return "text-amber-600 font-semibold";
  return "text-emerald-600 font-semibold";
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function AuftraegePage() {
  const router = useRouter();
  const [auftraege,          setAuftraege]          = useState<Auftrag[]>([]);
  const [loading,            setLoading]            = useState(true);
  const [error,              setError]              = useState("");
  const [infoMessage,        setInfoMessage]        = useState("");
  const [deleteTarget,       setDeleteTarget]       = useState<string | null>(null);
  const [selectedId,         setSelectedId]         = useState<string | null>(null);
  const [activeTab,          setActiveTab]          = useState<TabKey>("AUFTRAG");
  // Search inline dihapus — gunakan Ctrl+K Command Palette saja (single
  // source of truth, sesuai pola webapp).
  // Filter state — webapp TableFilters pattern (multi-select + docType).
  const [filters, setFilters] = useState<AuftragFilterState>(EMPTY_AUFTRAG_FILTERS);
  const [showLateOnly,       setShowLateOnly]       = useState(false);
  const [density,            setDensity]            = useState<"comfortable" | "compact">("comfortable");
  const [extractOpen,        setExtractOpen]        = useState(false);
  // Virtual scrolling: track scroll position + viewport height dari container.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollTop,          setScrollTop]          = useState(0);
  const [viewportH,          setViewportH]          = useState(600);
  const [savingId,           setSavingId]           = useState<string | null>(null);
  const [sortField,          setSortField]          = useState<string>(getDefaultSort("AUFTRAG").field);
  const [sortDir,            setSortDir]            = useState<"asc" | "desc">(getDefaultSort("AUFTRAG").dir);
  // Bulk select — set of selected auftrag IDs (port dari webapp /pindah).
  // Hanya aktif untuk view tabel; clear otomatis saat ganti tab/view.
  const [selectedIds,        setSelectedIds]        = useState<Set<string>>(new Set());
  const [bulkMoving,         setBulkMoving]         = useState(false);
  // Command palette (Ctrl+K) — port konsep webapp CommandPalette.tsx.
  const [paletteOpen,        setPaletteOpen]        = useState(false);
  // ID baris yang sedang "di-focus" hasil klik palette — scroll ke baris itu
  // + highlight sementara (~2.8 detik). Port pola initialFocusId webapp
  // ProjectTable: klik hasil search = jump & highlight, BUKAN buka edit.
  const [focusedId,          setFocusedId]          = useState<string | null>(null);
  // Right-click context menu state (port webapp ContextMenu)
  const [contextMenu,        setContextMenu]        = useState<ContextMenuState | null>(null);
  // Column visibility toggle — Set of column keys yang di-hide. Persist per
  // tab di localStorage (sama pola dengan webapp TableViewControls).
  const [hiddenCols,         setHiddenCols]         = useState<Set<string>>(new Set());
  const [colMenuOpen,        setColMenuOpen]        = useState(false);


  const selectedAuftrag = useMemo(
    () => (selectedId ? auftraege.find((a) => a.id === selectedId) ?? null : null),
    [selectedId, auftraege],
  );

  // ── Data loading ─────────────────────────────────────────────────────────────
  // `cache:"no-store"` supaya tidak ada respons lama dari HTTP cache (penting
  // untuk Command Palette: item yang baru dihapus / baru dibuat tercermin).
  const refetchAuftraege = useCallback(async (): Promise<void> => {
    try {
      const r = await fetch("/api/auftraege", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const data = await r.json();
      setAuftraege(data);
    } catch {
      setError("Failed to load Auftraege.");
    }
  }, []);

  useEffect(() => {
    void refetchAuftraege().finally(() => setLoading(false));
  }, [refetchAuftraege]);

  // Refetch tiap kali Command Palette dibuka — port pola webapp
  // (CommandPalette.tsx + page sheet) supaya hasil pencarian SELALU segar:
  // project yang dihapus langsung hilang, project baru langsung terindex.
  // Stale-while-revalidate: data lama tetap tampil sampai fetch selesai, jadi
  // tidak ada kedip "Memuat…".
  useEffect(() => {
    if (paletteOpen) void refetchAuftraege();
  }, [paletteOpen, refetchAuftraege]);

  // ── Per-status sort: saat ganti tab, load sort tersimpan (localStorage) atau
  //    fallback ke default per-status. Sort tidak nyangkut antar tab. ──────────
  useEffect(() => {
    const def = getDefaultSort(activeTab);
    let next = def;
    try {
      const raw = localStorage.getItem(sortStorageKey(activeTab));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.field === "string" && (parsed.dir === "asc" || parsed.dir === "desc")) {
          next = parsed;
        }
      }
    } catch { /* ignore corrupt */ }
    setSortField(next.field);
    setSortDir(next.dir);
  }, [activeTab]);

  // ── Derived data ─────────────────────────────────────────────────────────────
  const allBereichs = useMemo(() =>
    [...new Set(auftraege.map((a) => a.bereichsleitung).filter(Boolean))].sort(), [auftraege]);
  const allFormats = useMemo(() =>
    [...new Set(auftraege.map((a) => a.format).filter(Boolean))].sort(), [auftraege]);
  const allCoordinators = useMemo(() =>
    [...new Set(auftraege.map((a) => a.coordinator || a.projektleitung).filter(Boolean))].sort(), [auftraege]);

  const filtered = useMemo(() => {
    let list = auftraege.filter((a) => a.status === activeTab);
    if (filters.bereichsleitung.length > 0) {
      const set = new Set(filters.bereichsleitung);
      list = list.filter((a) => set.has(a.bereichsleitung));
    }
    if (filters.format.length > 0) {
      const set = new Set(filters.format);
      list = list.filter((a) => set.has(a.format));
    }
    if (filters.coordinator.length > 0) {
      const set = new Set(filters.coordinator);
      list = list.filter((a) => set.has(a.coordinator) || set.has(a.projektleitung));
    }
    if (filters.docType) {
      list = list.filter((a) => (a.docType || "auftrag") === filters.docType);
    }
    if (showLateOnly) {
      list = list.filter(isLateAny);
    }
    return list;
  }, [auftraege, activeTab, filters, showLateOnly]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of TABS) c[t.key] = auftraege.filter((a) => a.status === t.key).length;
    return c;
  }, [auftraege]);

  const overtimeCount = useMemo(() => auftraege.filter(isOvertime).length, [auftraege]);

  const lateSummary = useMemo(() => ({
    missed:   filtered.filter(isMissedDeadline).length,
    tomorrow: filtered.filter(isDeadlineTomorrow).length,
    piLate:   filtered.filter(isPiLate).length,
  }), [filtered]);

  const sorted = useMemo(() => {
    if (!sortField) return filtered;
    return [...filtered].sort((a, b) => compareAuftrag(a, b, sortField, sortDir));
  }, [filtered, sortField, sortDir]);

  // ── Virtual scrolling (port pola webapp ProjectTable) ──────────────────────
  // Render hanya baris di viewport + buffer kecil. Untuk dataset kecil
  // (≤ threshold) skip virtualisasi. Pakai spacer-row approach supaya tetap
  // <table> semantic (tidak break sticky thead / sticky kolom).
  const rowHeight = ROW_HEIGHT_BY_DENSITY[density];
  const virtualWindow = useMemo(() => {
    if (sorted.length <= VIRTUALIZE_THRESHOLD) {
      return { enabled: false, startIdx: 0, endIdx: sorted.length, topSpacer: 0, bottomSpacer: 0 };
    }
    const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - VIRTUAL_BUFFER_ROWS);
    const visibleCount = Math.ceil(viewportH / rowHeight) + VIRTUAL_BUFFER_ROWS * 2;
    const endIdx = Math.min(sorted.length, startIdx + visibleCount);
    return {
      enabled: true,
      startIdx,
      endIdx,
      topSpacer: startIdx * rowHeight,
      bottomSpacer: (sorted.length - endIdx) * rowHeight,
    };
  }, [sorted.length, scrollTop, viewportH, rowHeight]);

  // Baris yang benar-benar di-render (window). Simpan absolute index untuk
  // zebra striping + jump-to-focus.
  const windowedRows = useMemo(
    () => sorted.slice(virtualWindow.startIdx, virtualWindow.endIdx),
    [sorted, virtualWindow.startIdx, virtualWindow.endIdx],
  );

  // Kolom config-driven (replika webapp) per status, di-filter hiddenCols.
  const tableCols = useMemo(
    () => columnsForStatus(activeTab).filter((c) => !hiddenCols.has(String(c.key))),
    [activeTab, hiddenCols],
  );
  const { groupSpans, mergedKeys } = useMemo(() => buildGroups(tableCols), [tableCols]);

  // Klik header (3-state cycle): kolom belum aktif → asc; asc → desc; desc →
  // reset ke default per-status. Persist per status ke localStorage supaya
  // tidak nyangkut antar tab + ingat pilihan setelah reload.
  const handleSort = useCallback((field: string) => {
    let next: { field: string; dir: "asc" | "desc" };
    if (sortField !== field) {
      next = { field, dir: "asc" };
    } else if (sortDir === "asc") {
      next = { field, dir: "desc" };
    } else {
      next = getDefaultSort(activeTab); // desc → reset
    }
    setSortField(next.field);
    setSortDir(next.dir);
    try {
      localStorage.setItem(sortStorageKey(activeTab), JSON.stringify(next));
    } catch { /* ignore */ }
  }, [sortField, sortDir, activeTab]);

  // ── Handlers ─────────────────────────────────────────────────────────────────

  // Primitive: PUT patch ke server + update state, TANPA record undo. Dipakai
  // oleh handleSave/move untuk apply + oleh undo/redo functions untuk replay.
  const applyPatch = useCallback(async (id: string, patch: Record<string, unknown>) => {
    const res = await fetch(`/api/auftraege/${id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error("PUT failed");
    const updated = await res.json();
    setAuftraege((list) => list.map((a) => a.id === id ? updated : a));
    return updated as Auftrag;
  }, []);

  const handleSave = useCallback(async (id: string, field: string, value: unknown) => {
    const prev = auftraege.find((a) => a.id === id);
    if (!prev) return;
    const oldValue = prev[field as keyof Auftrag];
    if (String(oldValue) === String(value)) return;
    setSavingId(id);
    setAuftraege((list) => list.map((a) => a.id === id ? { ...a, [field]: value } : a));
    try {
      await applyPatch(id, { [field]: value });
      // Record undo: kembalikan ke nilai lama; redo: terapkan lagi.
      pushAction({
        label: `Edit ${field}`,
        undo: async () => { await applyPatch(id, { [field]: oldValue }); },
        redo: async () => { await applyPatch(id, { [field]: value }); },
      });
    } catch {
      setAuftraege((list) => list.map((a) => a.id === id ? prev : a));
      setError("Failed to save.");
    } finally { setSavingId(null); }
  }, [auftraege, applyPatch]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await fetch(`/api/auftraege/${deleteTarget}`, { method: "DELETE" });
      setAuftraege((prev) => prev.filter((a) => a.id !== deleteTarget));
      if (selectedId === deleteTarget) setSelectedId(null);
    } catch { setError("Failed to delete."); }
    setDeleteTarget(null);
  }, [deleteTarget, selectedId]);

  // ── Bulk operations ──────────────────────────────────────────────────────
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  // Inti move logic — terima ids explicit. Dipakai oleh bulk toolbar (memakai
  // selectedIds) dan context menu (memakai clicked row atau selection).
  const moveAuftraegeToStatus = useCallback(async (ids: string[], newStatus: string) => {
    if (ids.length === 0) return;
    // Capture status lama per id untuk undo (sebelum mutasi).
    const oldStatuses = new Map<string, string>();
    for (const id of ids) {
      const a = auftraege.find((x) => x.id === id);
      if (a) oldStatuses.set(id, a.status);
    }
    setBulkMoving(true); setError("");
    try {
      // Sequential PUT — Prisma SQLite tidak suka concurrent write banyak.
      const results: Auftrag[] = [];
      for (const id of ids) {
        const r = await fetch(`/api/auftraege/${id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        });
        if (r.ok) results.push(await r.json());
      }
      setAuftraege((list) => list.map((a) => {
        const updated = results.find((r) => r.id === a.id);
        return updated ?? a;
      }));
      setSelectedIds(new Set());
      setInfoMessage(`${results.length} order dipindahkan ke ${STATUS_LABEL[newStatus] || newStatus}.`);
      // Record undo: kembalikan tiap id ke status lamanya; redo: pindah lagi.
      pushAction({
        label: `Pindah ${ids.length} order ke ${STATUS_LABEL[newStatus] || newStatus}`,
        undo: async () => {
          for (const id of ids) {
            const old = oldStatuses.get(id);
            if (old) await applyPatch(id, { status: old });
          }
        },
        redo: async () => {
          for (const id of ids) await applyPatch(id, { status: newStatus });
        },
      });
    } catch (err) { setError((err as Error).message); }
    finally { setBulkMoving(false); }
  }, [auftraege, applyPatch]);

  const handleBulkMove = useCallback((newStatus: string) => {
    moveAuftraegeToStatus(Array.from(selectedIds), newStatus);
  }, [selectedIds, moveAuftraegeToStatus]);

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`Hapus ${selectedIds.size} order? Tindakan ini tidak bisa di-undo.`)) return;
    setBulkMoving(true); setError("");
    const ids = Array.from(selectedIds);
    try {
      for (const id of ids) {
        await fetch(`/api/auftraege/${id}`, { method: "DELETE" });
      }
      setAuftraege((list) => list.filter((a) => !ids.includes(a.id)));
      setSelectedIds(new Set());
      setInfoMessage(`${ids.length} order dihapus.`);
    } catch (err) { setError((err as Error).message); }
    finally { setBulkMoving(false); }
  }, [selectedIds]);

  // ── Right-click context menu handlers ────────────────────────────────────
  // Open menu — kalau row diklik-kanan ada di selectedIds, pakai seluruh
  // selection; kalau tidak, pakai hanya row tersebut (sesuai webapp pattern).
  const handleRowContextMenu = useCallback((e: React.MouseEvent, a: Auftrag) => {
    e.preventDefault();
    const isInSelection = selectedIds.has(a.id);
    const targetIds = isInSelection ? Array.from(selectedIds) : [a.id];
    setContextMenu({
      x: e.clientX, y: e.clientY,
      clickedId: a.id,
      targetIds,
      clickedInfo: { auftragNr: a.auftragNr, name: a.projektname, status: a.status },
    });
  }, [selectedIds]);

  // Copy ke clipboard format Excel template (TSV + HTML berwarna, NO
  // 61'3265.0000, tgl dd.mm.yy, koord slash, layout per-sheet). Port penuh dari
  // webapp lib/clipboardCopy.ts. Urutan baris ikut tampilan tabel (sorted).
  const handleCopyExcel = useCallback(async (ids: string[]) => {
    const idSet = new Set(ids);
    const rows: CopyRow[] = sorted
      .filter((a) => idSet.has(a.id))
      .map((a) => ({
        auftragNr: a.auftragNr ?? "",
        projektname: a.projektname ?? "",
        datenToAsia: a.datenToAsia ?? null,
        datenFromAsia: a.datenFromAsia ?? null,
        hoursTotal: a.hoursTotal ?? 0,
        coordinator: a.coordinator || a.projektleitung || "",
        rowColor: a.rowColor ?? null,
      }));
    if (rows.length === 0) return;
    const ok = await copyRowsForExcel(rows, activeTab);
    if (ok) {
      setInfoMessage(`${rows.length} baris disalin — paste (Ctrl+V) di Excel. Warna baris ikut tersalin.`);
    } else {
      setError("Gagal menyalin ke clipboard. Browser mungkin memblokir akses.");
    }
  }, [sorted, activeTab]);

  // ── Excel export (.xlsx multi-sheet) ──────────────────────────────────────
  // Export SEMUA status → workbook multi-sheet (satu sheet per status), styled
  // header + row colors. Generated server-side (/api/auftraege/export).
  // Sort tiap sheet disinkronkan dengan sort UI per-status via query param.
  const handleExportCSV = useCallback(() => {
    // Kumpulkan sort state per status dari localStorage → query string.
    const parts: string[] = [];
    for (const t of TABS) {
      try {
        const raw = localStorage.getItem(sortStorageKey(t.key));
        if (!raw) continue;
        const p = JSON.parse(raw);
        if (p && typeof p.field === "string" && (p.dir === "asc" || p.dir === "desc")) {
          parts.push(`${t.key}:${p.field}:${p.dir}`);
        }
      } catch { /* ignore */ }
    }
    const sortQ = parts.join(",");
    const href = sortQ
      ? `/api/auftraege/export?sort=${encodeURIComponent(sortQ)}`
      : "/api/auftraege/export";
    const link = document.createElement("a");
    link.href = href;
    link.download = `auftraege-${format(new Date(), "yyyy-MM-dd")}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setInfoMessage("Export Excel (.xlsx) dimulai — cek folder download.");
  }, []);

  // Clear selection + reset render cap saat ganti tab.
  useEffect(() => { setSelectedIds(new Set()); }, [activeTab]);

  // Scroll + resize observer untuk virtual scrolling. Throttle scroll via rAF
  // supaya tidak re-render > 60fps.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setViewportH(el.clientHeight);
    let rafId: number | null = null;
    function onScroll() {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        if (el) setScrollTop(el.scrollTop);
        rafId = null;
      });
    }
    function onResize() { if (el) setViewportH(el.clientHeight); }
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  // Persist toggle "Hanya Late".
  useEffect(() => {
    try {
      if (localStorage.getItem("auftraege:showLateOnly") === "1") setShowLateOnly(true);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("auftraege:showLateOnly", showLateOnly ? "1" : "0"); } catch { /* ignore */ }
  }, [showLateOnly]);

  // Persist density tabel.
  useEffect(() => {
    try {
      if (localStorage.getItem("auftraege:density") === "compact") setDensity("compact");
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("auftraege:density", density); } catch { /* ignore */ }
  }, [density]);

  // Column visibility: load per tab dari localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`auftraege:hiddenCols:${activeTab}`);
      setHiddenCols(new Set(raw ? JSON.parse(raw) : []));
    } catch { setHiddenCols(new Set()); }
  }, [activeTab]);

  // Persist saat ada perubahan
  useEffect(() => {
    try {
      localStorage.setItem(`auftraege:hiddenCols:${activeTab}`, JSON.stringify(Array.from(hiddenCols)));
    } catch { /* localStorage full / disabled */ }
  }, [hiddenCols, activeTab]);

  const toggleCol = useCallback((key: string) => {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+K (palette), Ctrl+Z (undo), Ctrl+Shift+Z / Ctrl+Y (redo)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      // Jangan intercept saat user sedang mengetik di input/textarea/select —
      // supaya Ctrl+Z native di field tetap jalan.
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);

      if (key === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (key === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) void performRedo();
        else void performUndo();
      } else if (key === "y" && !typing) {
        e.preventDefault();
        void performRedo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // ── Deep-link: baca ?focus=<id> & ?tab=<status> dari URL saat data sudah
  //    dimuat → pindah tab + jump-highlight baris itu. Memungkinkan link ke
  //    Auftrag tertentu di-share/bookmark. Dibaca dari window.location (client-
  //    only) supaya tidak perlu Suspense boundary useSearchParams. Param
  //    dibersihkan dari URL setelah dipakai (sekali jalan, saat sudah ada data).
  const deepLinkApplied = useRef(false);
  useEffect(() => {
    if (deepLinkApplied.current || auftraege.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const focus = params.get("focus");
    const tab = params.get("tab");
    if (!focus && !tab) { deepLinkApplied.current = true; return; }

    let targetTab: TabKey | null = null;
    if (focus) {
      const a = auftraege.find((x) => x.id === focus);
      if (a) targetTab = a.status as TabKey;
    }
    if (!targetTab && tab && TABS.some((t) => t.key === tab)) {
      targetTab = tab as TabKey;
    }
    if (targetTab) setActiveTab(targetTab);
    if (focus) setFocusedId(focus);
    deepLinkApplied.current = true;

    // Bersihkan param dari URL (tanpa reload) supaya refresh berikutnya tidak
    // re-trigger highlight.
    const url = new URL(window.location.href);
    url.searchParams.delete("focus");
    url.searchParams.delete("tab");
    window.history.replaceState(null, "", url.pathname + (url.search || ""));
  }, [auftraege]);

  // ── Jump & highlight: ketika focusedId di-set (dari palette), scroll ke
  //    baris itu di tabel + clear highlight setelah 2.8 detik.
  //    Untuk virtualized list, baris target mungkin belum ter-render → set
  //    scrollTop = index × rowHeight dulu supaya masuk window, baru rAF×2 +
  //    scrollIntoView untuk presisi (port pola webapp).
  useEffect(() => {
    if (!focusedId) return;
    const idx = sorted.findIndex((a) => a.id === focusedId);
    const el = scrollContainerRef.current;
    if (idx >= 0 && el) {
      const target = Math.max(0, idx * rowHeight - el.clientHeight / 3);
      el.scrollTop = target;
      setScrollTop(target); // sync agar virtual window langsung include baris
    }
    let raf1 = 0, raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(`[data-row-id="${focusedId}"]`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    });
    const t = setTimeout(() => setFocusedId(null), 2800);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId, activeTab, sorted, rowHeight]);

  // ── Render ───────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="p-6">
      <h1 className="mb-6 text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Auftraege</h1>
      <div className="space-y-2">
        {[...Array(10)].map((_, i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg" style={{ background: "var(--bg-subtle)", animationDelay: `${i*50}ms` }} />
        ))}
      </div>
    </div>
  );

  return (
    <div className="auftraege-app flex h-full flex-col">

      {/* ── Sticky Topbar (gaya webapp AppShell) ──
          Sheet pill tabs + search + view toggle + actions.
          Active tab pakai accent orange #f5a524 (HMQ brand). */}
      <header
        className="sticky top-0 z-20 flex items-center gap-3 border-b px-4 py-2"
        style={{ background: "var(--background)", borderColor: "var(--border)" }}
      >
        {/* Sheet pill tabs — compact, selalu terlihat. View Kanban juga
            pakai pill yang sama supaya konsisten. */}
        <nav className="flex items-center gap-1 overflow-x-auto">
          {TABS.map(({ key, label }) => {
            const count = counts[key] || 0;
            const isActive = activeTab === key;
            const lateCount = key === "AUFTRAG"
              ? auftraege.filter((a) => a.status === "AUFTRAG" && (isMissedDeadline(a) || isDeadlineTomorrow(a))).length
              : key === "PROJECT_INFO"
                ? auftraege.filter((a) => a.status === "PROJECT_INFO" && isPiLate(a)).length : 0;
            return (
              <button
                key={key}
                onClick={() => { setActiveTab(key as TabKey); setSelectedId(null); }}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-[#f5a524] text-black"
                    : "opacity-60 hover:opacity-100 hover:bg-[var(--card)]"
                }`}
              >
                {label}
                <span className={`rounded px-1.5 py-px text-[10px] tabular-nums ${
                  isActive ? "bg-black/15 text-black" : "bg-[var(--card)] text-current opacity-70"
                }`}>{count}</span>
                {lateCount > 0 && (
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white">{lateCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {/* Search trigger — visual hint Ctrl+K */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Cari project / aksi (Ctrl+K)"
            className="inline-flex items-center gap-2 rounded border px-2.5 py-1 text-xs opacity-70 hover:opacity-100 transition-all"
            style={{ background: "var(--card)", borderColor: "var(--border)" }}
          >
            <span aria-hidden>🔍</span>
            <span className="opacity-60">Cari…</span>
            <kbd
              className="rounded border px-1 py-0.5 text-[10px] font-mono"
              style={{ background: "var(--background)", borderColor: "var(--border)" }}
            >
              Ctrl+K
            </kbd>
          </button>
          {/* Unified Extract PDF — 1 tombol, multi-file + docType per file */}
          <button onClick={() => setExtractOpen(true)}
            title="Extract PDF (Auftrag / Project Info, multi-file)"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium opacity-70 hover:opacity-100 transition-all"
            style={{ background: "var(--card)", borderColor: "var(--border)" }}
          >
            <UploadIcon />Extract PDF
          </button>
          <UndoRedoButtons />
          <button
            onClick={handleExportCSV}
            title="Export ke Excel (.xlsx)"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded bg-emerald-700/90 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-600 transition-colors"
          >
            <span aria-hidden>⬇</span> Export
          </button>
        </div>
      </header>

      {/* Content area with padding */}
      <div className="flex flex-1 flex-col min-h-0 px-4 py-3">


      {/* ── Banners ── */}
      {error && (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
          <button onClick={() => setError("")} className="ml-4 text-xs text-red-400 hover:text-red-600 underline">Dismiss</button>
        </div>
      )}
      {infoMessage && (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {infoMessage}
          <button onClick={() => setInfoMessage("")} className="ml-4 text-xs text-emerald-400 hover:text-emerald-600 underline">Dismiss</button>
        </div>
      )}
      {activeTab === "AUFTRAG" && lateSummary.missed > 0 && (
        <div className="mb-2 flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800">
          <span className="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse" />
          {lateSummary.missed} Auftrag melewati deadline kirim ke Bali — Project Info belum diterima
        </div>
      )}
      {activeTab === "AUFTRAG" && lateSummary.tomorrow > 0 && lateSummary.missed === 0 && (
        <div className="mb-2 flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800">
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-pulse" />
          {lateSummary.tomorrow} Auftrag deadline To Bali besok — pastikan Project Info sudah siap
        </div>
      )}
      {activeTab === "PROJECT_INFO" && lateSummary.piLate > 0 && (
        <div className="mb-2 flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800">
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
          {lateSummary.piLate} Project Info terlambat diterima setelah deadline Auftrag
        </div>
      )}

      {/* (Tabs lama dihapus — pindah ke sticky topbar atas sebagai pill) */}

      {/* ── Filters (webapp TableFilters pill-based pattern) ── */}
      <div className="mb-2 flex flex-wrap items-center gap-2 shrink-0 text-xs">
        <TableFilters
          filters={filters}
          onChange={setFilters}
          bereichsOptions={allBereichs}
          formatOptions={allFormats}
          coordinatorOptions={allCoordinators}
        />
        {/* Toggle "Hanya Late" — filter hanya tampilkan yang overdue/telat */}
        <button
          onClick={() => setShowLateOnly((v) => !v)}
          title="Tampilkan hanya yang overdue / telat / overtime"
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${
            showLateOnly
              ? "border-red-500/50 bg-red-500/15 text-red-700"
              : "border-[var(--border)] hover:bg-[var(--background)] opacity-70 hover:opacity-100"
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${showLateOnly ? "bg-red-500" : "opacity-40 bg-current"}`} />
          Hanya Late
        </button>
        <span className="ml-auto text-sm" style={{ color: "var(--text-muted)" }}>
          {selectedIds.size > 0 && (
            <>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="text-[#f5a524] hover:underline font-medium"
                title="Batal pilih semua"
              >
                {selectedIds.size} dipilih
              </button>
              <span className="opacity-50 mx-1.5">·</span>
              <span className="opacity-50">klik kanan baris untuk aksi</span>
              <span className="opacity-50 mx-1.5">·</span>
            </>
          )}
          {filtered.length} / {counts[activeTab] || 0}
        </span>
        {/* Column visibility menu */}
        {/* Density toggle — compact/comfortable */}
        <button
          onClick={() => setDensity((d) => d === "compact" ? "comfortable" : "compact")}
          title={density === "compact" ? "Density: Compact (klik → Comfortable)" : "Density: Comfortable (klik → Compact)"}
          className="flex items-center gap-1 rounded border px-2 py-1 text-xs opacity-70 hover:opacity-100 transition-all"
          style={{ background: "var(--card)", borderColor: "var(--border)" }}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            {density === "compact"
              ? <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 5.25h16.5M3.75 9h16.5m-16.5 3.75h16.5m-16.5 3.75h16.5M3.75 20.25h16.5" />
              : <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />}
          </svg>
          {density === "compact" ? "Compact" : "Normal"}
        </button>
        <div className="relative">
          <button
            onClick={() => setColMenuOpen((v) => !v)}
            title="Tampilkan/sembunyikan kolom"
            className="flex items-center gap-1 rounded border px-2 py-1 text-xs opacity-70 hover:opacity-100 transition-all"
            style={{ background: "var(--card)", borderColor: "var(--border)" }}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
            Kolom
            {hiddenCols.size > 0 && (
              <span className="rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-bold text-amber-700">
                {hiddenCols.size}
              </span>
            )}
          </button>
          {colMenuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setColMenuOpen(false)} />
              <div
                className="absolute right-0 top-full z-40 mt-1 min-w-[200px] rounded-lg p-1.5 shadow-lg"
                style={{ background: "var(--card)", border: "1px solid var(--border)" }}
              >
                <div className="px-2 py-1 text-[10px] uppercase tracking-wider opacity-50">
                  Tampilkan kolom
                </div>
                {TOGGLEABLE_COLS.filter((c) => {
                  // Hide options yang tidak relevan untuk tab aktif
                  if (c.key === "highlightInfo" && activeTab === "AUFTRAG") return false;
                  if (c.key === "completedAt" && activeTab !== "SELESAI") return false;
                  return true;
                }).map((c) => {
                  const visible = !hiddenCols.has(c.key);
                  return (
                    <label
                      key={c.key}
                      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-[var(--background)] transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => toggleCol(c.key)}
                        className="cursor-pointer accent-[#f5a524]"
                      />
                      <span className={visible ? "" : "opacity-50"}>{c.label}</span>
                      <span className="ml-auto text-[9px] opacity-40">{c.group}</span>
                    </label>
                  );
                })}
                {hiddenCols.size > 0 && (
                  <>
                    <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
                    <button
                      onClick={() => setHiddenCols(new Set())}
                      className="w-full rounded px-2 py-1 text-left text-xs text-blue-600 hover:bg-[var(--background)] transition-colors"
                    >
                      Reset (tampilkan semua)
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* (Bulk action toolbar dihapus — match webapp pattern:
          bulk operations dilakukan via right-click context menu yang sudah
          handle multi-row selection. User select rows dengan checkbox lalu
          right-click untuk Pindahkan/Copy/Hapus.) */}

      {/* ── Compact Table — webapp card style ──
          Pakai border-separate + border-spacing-0 supaya per-cell border bisa
          render dengan benar (border-collapse buggy dengan rowSpan + sticky). */}
      <div className="card min-h-0 flex-1 overflow-hidden">
        <div ref={scrollContainerRef} className="h-full overflow-auto">
          {/* density=compact → kecilkan padding vertical semua td via arbitrary variant */}
          <table className={`w-full ${density === "compact" ? "[&_tbody_td]:!py-1" : ""}`} style={{ borderCollapse: "separate", borderSpacing: 0 }}>
            <thead className="sticky top-0 z-10" style={{ background: "var(--background)" }}>
              {/* Webapp grouped header pattern (ProjectTable.tsx) — di-adapt
                  ke struktur staff_plan:
                  • Multi-col groups (PROJECT INFO, ORDER) → super-header
                    colSpan di row 1, sub-header label di row 2
                  • Single-col groups (KOORDINATOR, TO BALI, HOURS, HIGHLIGHT
                    INFO, TANGGAL SELESAI, STATUS) → rowSpan=2, label di tengah
                  • Setiap cell punya border-r (lewat CSS scoped .auftraege-app)
                    untuk grid lines visible
                  • Background sedikit beda antar row utk visual hierarchy */}
              {(() => {
                // Style helpers — DRY supaya konsisten antar cell
                const superBg = "var(--bg-subtle)";
                const superCls = "border-b px-3 py-2 text-[10px] font-bold uppercase tracking-[0.08em]";
                const subCls   = "border-b px-3 py-2 text-[11px] font-semibold normal-case tracking-normal";

                return (
                  <>
                    {/* ── Row 1: super-headers (config-driven, replika webapp) ── */}
                    <tr style={{ background: superBg }}>
                      {/* Checkbox utility — rowSpan=2, sticky-left (frozen corner) */}
                      <th rowSpan={2} className="border-b px-3 align-middle" style={{ borderColor: "var(--border)", background: "var(--background)", width: 40, minWidth: 40, maxWidth: 40, position: "sticky", left: 0, zIndex: 25 }}>
                        <input
                          type="checkbox"
                          checked={sorted.length > 0 && sorted.every((a) => selectedIds.has(a.id))}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedIds(new Set(sorted.map((a) => a.id)));
                            else setSelectedIds(new Set());
                          }}
                          className="cursor-pointer accent-blue-600"
                          aria-label="Select all"
                        />
                      </th>
                      {groupSpans.map((gs, gi) => {
                        const sortableHere = gs.mergeVertically && !!gs.soleKey;
                        const isSorted = sortableHere && sortField === gs.soleKey;
                        const stickyGroup = STICKY_KEYS.has(gs.firstKey);
                        const stickyStyle: React.CSSProperties = stickyGroup
                          ? { position: "sticky", left: STICKY_LEFT[gs.firstKey] ?? 0, zIndex: 25, background: superBg }
                          : { background: superBg };
                        return (
                          <th key={gi} colSpan={gs.span} rowSpan={gs.mergeVertically ? 2 : 1}
                            onClick={sortableHere ? () => handleSort(gs.soleKey!) : undefined}
                            className={`${superCls} ${gs.mergeVertically ? "text-center align-middle" : "text-left"} ${sortableHere ? "cursor-pointer" : ""} ${isSorted ? "text-[#f5a524]" : ""}`}
                            style={{ borderColor: "var(--border)", color: isSorted ? "#f5a524" : "var(--text-secondary)", ...stickyStyle }}>
                            <span className="inline-flex items-center gap-1">
                              {gs.group}
                              {sortableHere && <SortIcon field={gs.soleKey!} active={sortField} dir={sortDir} />}
                            </span>
                          </th>
                        );
                      })}
                    </tr>

                    {/* ── Row 2: sub-headers untuk kolom non-merged ── */}
                    <tr style={{ background: "var(--background)" }}>
                      {tableCols.filter((c) => !mergedKeys.has(String(c.key))).map((col) => {
                        const key = String(col.key);
                        const sticky = STICKY_KEYS.has(key);
                        const isSorted = sortField === key;
                        return (
                          <th key={key}
                            onClick={() => handleSort(key)}
                            className={`${subCls} text-left cursor-pointer ${isSorted ? "text-[#f5a524]" : ""}`}
                            style={{ borderColor: "var(--border)", background: "var(--background)", color: isSorted ? "#f5a524" : "var(--text-secondary)", width: col.width, minWidth: col.width, maxWidth: col.width, ...(sticky ? { position: "sticky", left: STICKY_LEFT[key] ?? 0, zIndex: 25 } : {}) }}>
                            <span className="inline-flex items-center gap-1">
                              {col.label || col.group}
                              <SortIcon field={key} active={sortField} dir={sortDir} />
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </>
                );
              })()}
            </thead>
            <tbody>
              {/* Top spacer — tinggi = jumlah baris di atas viewport × rowHeight,
                  supaya tinggi scroll total benar (scrollbar akurat). */}
              {virtualWindow.enabled && virtualWindow.topSpacer > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={tableCols.length + 1} style={{ height: virtualWindow.topSpacer, padding: 0, border: 0 }} />
                </tr>
              )}
              {windowedRows.map((a, localIdx) => {
                // Absolute index di `sorted` — untuk zebra striping yang konsisten
                // walau window bergeser.
                const idx = virtualWindow.startIdx + localIdx;
                const overtime    = isOvertime(a);
                const overdateRow = isOverdate(a);
                const missed      = isMissedDeadline(a);
                const tomorrow    = isDeadlineTomorrow(a);
                const piLate      = isPiLate(a);
                const lateDays    = piLateDays(a);
                const isSaving    = savingId === a.id;
                const isSelected  = selectedId === a.id;
                const isFocused   = a.id === focusedId; // highlight sementara hasil klik palette
                const isDetailRow = activeTab !== "AUFTRAG";

                // Background efektif row — dipakai sticky-left cells supaya
                // konten yang ter-scroll di bawahnya tidak tembus. Cocokkan
                // dengan logika bg <tr>: selected > rowColor > zebra.
                const rowBg = isFocused
                  ? "#fde68a"
                  : isSelected
                  ? "var(--nav-active-bg)"
                  : (a.rowColor || (idx % 2 === 0 ? "var(--bg-elevated)" : "var(--bg-subtle)"));
                // Style sticky-left untuk frozen block (checkbox + No + Nama).
                const stickyTd = (left: number): React.CSSProperties => ({
                  position: "sticky", left, zIndex: 5, background: rowBg,
                });

                let toBaliDisplay: React.ReactNode;
                if (!a.datenToAsia) {
                  toBaliDisplay = <span style={{ color: "var(--text-disabled)" }}>–</span>;
                } else if (missed) {
                  toBaliDisplay = (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                      <span className="font-semibold text-red-600">{fmtDate(a.datenToAsia)}</span>
                    </span>
                  );
                } else if (tomorrow) {
                  toBaliDisplay = (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                      <span className="font-semibold text-amber-600">{fmtDate(a.datenToAsia)}</span>
                    </span>
                  );
                } else if (piLate) {
                  toBaliDisplay = (
                    <span className="inline-flex items-center gap-1">
                      <span className="font-semibold text-amber-600">{fmtDate(a.datenToAsia)}</span>
                      <span className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-700">+{lateDays}d</span>
                    </span>
                  );
                } else {
                  toBaliDisplay = (
                    <span style={{ color: "var(--text-secondary)" }}>{fmtDate(a.datenToAsia)}</span>
                  );
                }

                return (
                  <tr key={a.id}
                    data-row-id={a.id}
                    onClick={() => setSelectedId(isSelected ? null : a.id)}
                    onContextMenu={(e) => handleRowContextMenu(e, a)}
                    style={
                      isFocused
                        ? { backgroundColor: "#fde68a" }
                        : isSelected
                          ? { backgroundColor: "var(--nav-active-bg)" }
                          : a.rowColor
                            ? { backgroundColor: a.rowColor }
                            : idx % 2 === 0
                              ? { backgroundColor: "var(--bg-elevated)" }
                              : { backgroundColor: "var(--bg-subtle)" }
                    }
                    className={`group cursor-pointer transition-colors ${
                      isFocused
                        ? "ring-2 ring-inset ring-amber-500"
                        : isSelected
                          ? "ring-1 ring-inset ring-blue-400"
                          : "hover:brightness-95"
                    } ${
                      isFocused
                        ? "border-l-[3px] border-l-amber-500"
                        : overtime  ? "border-l-[3px] border-l-red-500"
                        : missed  ? "border-l-[3px] border-l-red-400"
                        : tomorrow ? "border-l-[3px] border-l-amber-400"
                        : piLate  ? "border-l-[3px] border-l-amber-300"
                        : "border-l-[3px] border-l-transparent"
                    }`}>

                    {/* Bulk select checkbox — sticky-left (frozen block) */}
                    <td className="border-r border-t px-3 py-3 text-center" style={{ borderColor: "var(--border)", width: 40, minWidth: 40, maxWidth: 40, ...stickyTd(0) }} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(a.id)}
                        onChange={() => toggleSelect(a.id)}
                        className="cursor-pointer accent-blue-600"
                        aria-label={`Pilih ${a.auftragNr}`}
                      />
                    </td>

                    {/* ── Data cells — config-driven (replika webapp), urutan + grouping
                          sesuai columnsForStatus. Special cells: auftragNr (sticky +
                          indicators + PDF), projektname (sticky), datenToAsia (late),
                          hoursTotal (OT/OD), highlightInfo, completedAt, video. ── */}
                    {tableCols.map((col) => {
                      const key = String(col.key);
                      const sticky = STICKY_KEYS.has(key);
                      const baseStyle: React.CSSProperties = sticky
                        ? { borderColor: "var(--border)", width: col.width, minWidth: col.width, maxWidth: col.width, ...stickyTd(STICKY_LEFT[key] ?? 0) }
                        : { width: col.width, minWidth: col.width, maxWidth: col.width };
                      const stickyCls = sticky ? "border-r border-t " : "";

                      if (key === "auftragNr") {
                        return (
                          <td key={key} className={`${stickyCls}px-4 py-3`} style={baseStyle}>
                            <div className="flex items-center gap-2">
                              {overtime  ? <span className="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse" title="Overtime" />
                                : missed   ? <span className="h-2 w-2 shrink-0 rounded-full bg-red-400 animate-pulse" title="Deadline lewat" />
                                : tomorrow ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-pulse" title="Deadline besok" />
                                : piLate   ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" title={`PI terlambat ${lateDays}h`} />
                                : <span className="h-2 w-2 shrink-0" />}
                              <span className={`font-mono text-sm font-semibold ${isSaving ? "opacity-50" : ""}`} style={{ color: "var(--text-primary)" }}>{a.auftragNr}</span>
                              {a.auftragPdfPath && (
                                <a href={a.auftragPdfPath} target="_blank" rel="noreferrer" title="Auftrag PDF"
                                  onClick={(e) => e.stopPropagation()} className="hover:text-blue-500" style={{ color: "var(--text-disabled)" }}><PdfIcon /></a>
                              )}
                              {a.projectInfoPdfPath && (
                                <a href={a.projectInfoPdfPath} target="_blank" rel="noreferrer" title="Project Info PDF"
                                  onClick={(e) => e.stopPropagation()} className="text-violet-300 hover:text-violet-600"><PdfIcon /></a>
                              )}
                            </div>
                          </td>
                        );
                      }
                      if (key === "projektname") {
                        return (
                          <td key={key} className={`${stickyCls}px-4 py-3`} style={baseStyle}>
                            <span className="text-sm font-medium truncate block" style={{ color: "var(--text-primary)", maxWidth: col.width - 16 }} title={a.projektname}>
                              {a.projektname || <span style={{ color: "var(--text-disabled)", fontWeight: "normal" }}>–</span>}
                            </span>
                          </td>
                        );
                      }
                      if (key === "coordinator") {
                        return (
                          <td key={key} className="px-4 py-3" style={baseStyle}>
                            <span className="text-sm truncate block" style={{ color: "var(--text-secondary)", maxWidth: col.width - 16 }} title={a.coordinator || a.projektleitung}>
                              {a.coordinator || a.projektleitung || <span style={{ color: "var(--text-disabled)" }}>–</span>}
                            </span>
                          </td>
                        );
                      }
                      if (key === "datenToAsia") {
                        return <td key={key} className="px-4 py-3 text-center font-mono text-sm" style={baseStyle}>{toBaliDisplay}</td>;
                      }
                      if (key === "hoursTotal") {
                        return (
                          <td key={key} className="px-4 py-3 text-right" style={baseStyle}>
                            <div className="flex flex-col items-end gap-0.5">
                              <span className={`font-mono text-sm font-semibold ${overtime ? "text-red-600" : ""}`} style={!overtime ? { color: "var(--text-secondary)" } : {}}>
                                {a.hoursTotal > 0 ? `${a.hoursTotal}h` : <span style={{ color: "var(--text-disabled)" }}>–</span>}
                              </span>
                              <div className="flex gap-1">
                                {overtime && <span className="rounded text-[10px] font-bold leading-none px-1 py-0.5 bg-red-100 text-red-600">OT</span>}
                                {isDetailRow && overdateRow && <span className="rounded text-[10px] font-bold leading-none px-1 py-0.5 bg-orange-100 text-orange-600">OD</span>}
                              </div>
                            </div>
                          </td>
                        );
                      }
                      if (key === "highlightInfo") {
                        return (
                          <td key={key} className="px-4 py-3" style={baseStyle}>
                            {a.highlightInfo ? (
                              <span className="inline-flex items-center gap-1 truncate rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-700" style={{ maxWidth: col.width - 16 }} title={a.highlightInfo}>
                                <svg className="h-2.5 w-2.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0-10.36L2.697 16.126c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0z" />
                                </svg>
                                <span className="truncate">{a.highlightInfo}</span>
                              </span>
                            ) : <span style={{ color: "var(--text-disabled)" }} className="text-xs">–</span>}
                          </td>
                        );
                      }
                      if (key === "completedAt") {
                        return (
                          <td key={key} className="px-4 py-3 text-center font-mono text-xs" style={baseStyle}>
                            {a.completedAt ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                                </svg>
                                {fmtDate(a.completedAt)}
                              </span>
                            ) : <span style={{ color: "var(--text-disabled)" }}>–</span>}
                          </td>
                        );
                      }

                      // ── Generic cells by type ──
                      const raw = a[col.key as keyof Auftrag];
                      let content: React.ReactNode;
                      let alignCls = "text-left";
                      if (col.type === "boolean") {
                        content = raw ? <span className="text-emerald-600 font-bold">✓</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
                        alignCls = "text-center";
                      } else if (col.type === "date") {
                        const v = raw as string | null;
                        content = v ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{fmtDate(v)}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
                        alignCls = "text-center";
                      } else if (col.type === "number") {
                        content = (raw !== null && raw !== undefined && Number(raw) !== 0)
                          ? <span className="font-mono text-sm" style={{ color: "var(--text-secondary)" }}>{String(raw)}</span>
                          : <span style={{ color: "var(--text-disabled)" }}>–</span>;
                        alignCls = "text-right";
                      } else {
                        const s = raw === null || raw === undefined ? "" : String(raw);
                        content = s
                          ? <span className="text-xs truncate block" style={{ color: "var(--text-secondary)", maxWidth: col.width - 16 }} title={s}>{s}</span>
                          : <span style={{ color: "var(--text-disabled)" }}>–</span>;
                      }
                      return <td key={key} className={`px-4 py-3 ${alignCls}`} style={baseStyle}>{content}</td>;
                    })}
                  </tr>
                );
              })}
              {/* Bottom spacer — tinggi = jumlah baris di bawah viewport × rowHeight. */}
              {virtualWindow.enabled && virtualWindow.bottomSpacer > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={tableCols.length + 1} style={{ height: virtualWindow.bottomSpacer, padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="py-24 text-center text-xs italic opacity-50">
              Belum ada order di <span className="font-medium not-italic opacity-80">{TABS.find(t => t.key === activeTab)?.label}</span>.
            </div>
          )}
        </div>
      </div>

      {/* Tutup content padding wrapper */}
      </div>

      {/* ── Slide-over Detail Panel (webapp SideEditPanel pattern) ── */}
      {selectedAuftrag && (
        <AuftragSlideOver
          auftrag={selectedAuftrag}
          onClose={() => setSelectedId(null)}
          onSaved={(updated) => {
            setAuftraege((list) => list.map((a) => a.id === updated.id ? updated : a));
          }}
          onDelete={(id) => setDeleteTarget(id)}
        />
      )}

      {/* ── Delete confirm ── */}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete Auftrag"
          message="Delete this order? This will NOT delete the linked project."
          confirmLabel="Delete" confirmVariant="danger"
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* ── Right-click Context Menu ── */}
      {contextMenu && (
        <AuftragContextMenu
          menu={contextMenu}
          currentStatus={activeTab}
          onMove={(ids, target) => moveAuftraegeToStatus(ids, target)}
          onEdit={(id) => setSelectedId(id)}
          onCopyExcel={(ids) => handleCopyExcel(ids)}
          onDelete={(ids) => {
            if (ids.length === 1) setDeleteTarget(ids[0]);
            else { setSelectedIds(new Set(ids)); handleBulkDelete(); }
          }}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* ── Command Palette (Ctrl+K) ──
          Klik hasil = pindah tab status auftrag itu + scroll ke baris +
          highlight sementara. BUKAN buka slide-over edit. Sengaja, supaya user
          tidak terpaksa langsung masuk mode edit (port pola webapp ProjectTable
          initialFocusId — search = jump & highlight). */}
      {paletteOpen && (
        <CommandPalette
          auftraege={auftraege}
          onClose={() => setPaletteOpen(false)}
          onNavigate={(p) => router.push(p)}
          onSetTab={(k) => setActiveTab(k as TabKey)}
          onSelectAuftrag={(id) => {
            const a = auftraege.find((x) => x.id === id);
            if (a) setActiveTab(a.status as TabKey);
            setFocusedId(id);
            // Tulis ke URL supaya bisa di-share/bookmark (tanpa reload). Tandai
            // sudah-applied agar efek deep-link tidak re-trigger dari URL ini.
            deepLinkApplied.current = true;
            const url = new URL(window.location.href);
            url.searchParams.set("focus", id);
            if (a) url.searchParams.set("tab", a.status);
            window.history.replaceState(null, "", url.pathname + url.search);
          }}
        />
      )}

      <ExtractModal
        open={extractOpen}
        onClose={() => setExtractOpen(false)}
        onSaved={async ({ created, updated, deleted, failed }) => {
          // Refresh data — modal yang putuskan kapan menutup (kalau ada
          // peringatan/skipped, modal tetap terbuka menampilkan laporan).
          await refetchAuftraege();
          const parts: string[] = [];
          if (created) parts.push(`${created} baru`);
          if (updated) parts.push(`${updated} ditimpa`);
          if (deleted) parts.push(`${deleted} Auftrag digantikan`);
          if (failed) parts.push(`${failed} dilewati / gagal`);
          setInfoMessage(`Extract selesai — ${parts.join(", ") || "tidak ada perubahan"}.`);
        }}
      />
    </div>
  );
}

// ── Icon helpers (dipakai di topbar + bulk toolbar + table headers) ──
function Spinner() {
  return (
    <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
      <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
    </svg>
  );
}
function UploadIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
    </svg>
  );
}
function PdfIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
    </svg>
  );
}
function SortIcon({ field, active, dir }: { field: string; active: string; dir: "asc" | "desc" }) {
  const isActive = active === field;
  return (
    <span className={`inline-flex flex-col leading-[0] transition-opacity ${isActive ? "opacity-100 text-blue-500" : "opacity-40"}`}>
      <svg className={`h-2.5 w-2.5 ${isActive && dir === "asc" ? "text-blue-500" : "text-current"}`} viewBox="0 0 10 6" fill="currentColor">
        <path d="M5 0L10 6H0L5 0Z" />
      </svg>
      <svg className={`h-2.5 w-2.5 ${isActive && dir === "desc" ? "text-blue-500" : "text-current"}`} viewBox="0 0 10 6" fill="currentColor">
        <path d="M5 6L0 0H10L5 6Z" />
      </svg>
    </span>
  );
}
