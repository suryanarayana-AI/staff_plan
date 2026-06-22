"use client";

import {
  useEffect, useState, useRef, useCallback, useMemo,
} from "react";
import { format } from "date-fns";
import ConfirmDialog from "@/components/ConfirmDialog";
import CommandPalette from "@/components/auftraege/CommandPalette";
import AuftragContextMenu, { type ContextMenuState } from "@/components/auftraege/AuftragContextMenu";
import AuftragSlideOver from "@/components/auftraege/AuftragSlideOver";
import StaffingSlideOver from "@/components/auftraege/StaffingSlideOver";
import TableFilters, { type AuftragFilterState, EMPTY_AUFTRAG_FILTERS } from "@/components/auftraege/TableFilters";
import { useRouter } from "next/navigation";
import type { Auftrag } from "@/types";
import {
  compareAuftrag,
  getDefaultSort,
  sortStorageKey,
  isSortable,
  getColumnType,
  getSelisihMulaiDays,
} from "@/lib/auftragSort";
import { columnsForStatus, STICKY_KEYS, type Col } from "@/lib/auftragColumns";
import { copyRowsForExcel, type CopyRow } from "@/lib/clipboardCopy";
import DataTable, { type DTColumn, type Density } from "@/components/DataTable";
import ExtractModal from "@/components/auftraege/ExtractModal";
import TruncTip from "@/components/auftraege/TruncTip";
import {
  pushAction,
  performUndo,
  performRedo,
} from "@/lib/undoStore";
import UndoRedoButtons from "@/components/auftraege/UndoRedoButtons";

// ── Constants ──────────────────────────────────────────────────────────────────

// Catatan: visibilitas kolom kini di-derive dari config kolom penuh
// (columnsForStatus) di menu "Kolom" — SEMUA kolom bisa di-toggle kecuali
// sticky NO + NAMA (wajib), sama dengan webapp TableViewControls. Tidak ada
// lagi subset hardcoded.

// Status workflow aligned dengan webapp (lihat webapp/web/src/lib/status.ts):
//   AUFTRAG → PROJECT_INFO → READY → ON_PROCESS → NILAI_STAFF → SELESAI
// Catatan: fitur arsip (AUFTRAG_INACTIVE) sudah dihapus — disamakan dengan
// webapp. Saat Project Info untuk projektNo yang sama disimpan, baris Auftrag
// langsung DIHAPUS (lihat /api/auftraege POST + /upload-pi-pdf).
const TABS = [
  { key: "AUFTRAG",          label: "Auftrag"        },
  { key: "PROJECT_INFO",     label: "Project Info"   },
  { key: "READY",            label: "Ready"  },
  { key: "ON_PROCESS",       label: "On Process"     },
  { key: "NILAI_STAFF",      label: "Nilai Staff"    },
  { key: "SELESAI",          label: "Selesai"        },
] as const;

type TabKey = typeof TABS[number]["key"];
type MoveProjectKind = "regular" | "video" | "manual";
type PendingMove = { ids: string[]; targetStatus: string };

function createEmptyAuftragFilters(): AuftragFilterState {
  return {
    ...EMPTY_AUFTRAG_FILTERS,
    bereichsleitung: [],
    format: [],
    coordinator: [],
    processStatuses: [],
  };
}

function createFiltersByTab(): Record<TabKey, AuftragFilterState> {
  return Object.fromEntries(
    TABS.map((tab) => [tab.key, createEmptyAuftragFilters()])
  ) as Record<TabKey, AuftragFilterState>;
}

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
  READY:            "Ready",
  ON_PROCESS:       "On Process",
  NILAI_STAFF:      "Nilai Staff",
  SELESAI:          "Selesai",
};

// ── Shared chrome styles (seirama dengan website: rounded-md, tanpa ghost
//    opacity, hover pakai --nav-hover-bg). ──
// Tombol ikon ringkas (Cari, overflow ⋯, toggle Late) di satu bar header.
// PENTING: background lewat class bg-[var(--card)] (BUKAN inline style) supaya
// hover:bg-[var(--nav-hover-bg)] tidak ditimpa inline style → hover jalan.
const ICON_BTN_CLS =
  "inline-flex h-7 w-7 items-center justify-center rounded-md border bg-[var(--card)] transition-colors hover:bg-[var(--nav-hover-bg)]";
// Tombol sekunder berlabel (Export) — tinggi h-7 agar selaras dgn primary & ikon.
const SECONDARY_BTN_CLS =
  "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border bg-[var(--card)] px-3 text-xs font-medium transition-colors hover:bg-[var(--nav-hover-bg)]";
// Hanya border + warna teks (background di-handle class biar hover tidak ketimpa).
const SECONDARY_BTN_STYLE: React.CSSProperties = {
  borderColor: "var(--border)",
  color: "var(--text-secondary)",
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtDate(d: string | null | undefined): string {
  if (!d) return "–";
  try { return format(new Date(d), "dd.MM.yyyy"); } catch { return "–"; }
}

function toInputDate(d: string | null | undefined): string {
  if (!d) return "";
  try { return format(new Date(d), "yyyy-MM-dd"); } catch { return ""; }
}

/**
 * Nilai koordinator placeholder dari PDF Auftrag Jerman (belum ditugaskan):
 * "XXX" / "XX" / "N.N." / "TBD" / "-" / "?". Diperlakukan sebagai KOSONG supaya
 * tidak tampil di kolom Koordinator (webapp tidak menampilkan placeholder ini).
 * Menangani juga data lama yang terlanjur tersimpan coordinator="XXX".
 */
function isPlaceholderName(v: string | null | undefined): boolean {
  const t = (v ?? "").trim().toUpperCase();
  return t === "" || t === "-" || t === "?" || t === "N.N." || t === "NN" || t === "TBD" || /^X+$/.test(t);
}
function koordOf(a: Auftrag): string {
  return isPlaceholderName(a.coordinator) ? "" : a.coordinator;
}

function isOvertime(a: Auftrag)   { return a.hoursTotal > 0 && a.timeNeeded > a.hoursTotal; }
function isOverdate(a: Auftrag)   {
  if (!a.datenabgabe || !a.datenFromAsia) return false;
  return new Date(a.datenFromAsia) > new Date(a.datenabgabe);
}
function startOfLocalDay(d: string | null | undefined): Date | null {
  if (!d) return null;
  const match = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const parsed = new Date(d);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0,0,0,0);
  return parsed;
}
function projectInfoDeadlineOffsetDays(a: Auftrag): number | null {
  if (!a.datenToAsia || a.status !== "AUFTRAG") return null;
  const today = new Date(); today.setHours(0,0,0,0);
  const deadline = startOfLocalDay(a.datenToAsia);
  if (!deadline) return null;
  return Math.floor((deadline.getTime() - today.getTime()) / 86400000);
}
function isProjectInfoDeadlineDueOrLate(a: Auftrag) {
  const diff = projectInfoDeadlineOffsetDays(a);
  return diff !== null && diff <= 0;
}
function isPiLate(a: Auftrag) {
  if (!a.piUploadedAt || !a.datenToAsia) return false;
  return new Date(a.piUploadedAt) > new Date(a.datenToAsia);
}
function piLateDays(a: Auftrag): number {
  if (!a.piUploadedAt || !a.datenToAsia) return 0;
  return Math.ceil((new Date(a.piUploadedAt).getTime() - new Date(a.datenToAsia).getTime()) / 86400000);
}
function projectInfoDelayDays(a: Auftrag): number {
  const diff = projectInfoDeadlineOffsetDays(a);
  return diff === null ? 0 : Math.max(0, -diff);
}
function projectInfoDeadlineTitle(a: Auftrag): string {
  const diff = projectInfoDeadlineOffsetDays(a);
  if (diff === 0) return `Sudah hari H - Project Info belum tersedia ! `;
  if (diff !== null && diff > 0) return "Deadline Project Info belum masuk hari H ";
  return `Sudah lewat ${projectInfoDelayDays(a)} hari - Project Info belum tersedia ! `;
}

// Gabungan semua kondisi "telat" — dipakai filter "Hanya Late".
function isLateAny(a: Auftrag): boolean {
  return isOvertime(a) || isOverdate(a) || isProjectInfoDeadlineDueOrLate(a) || isPiLate(a);
}

function startsWithI(value: string | null | undefined): boolean {
  return /^i/i.test((value ?? "").trim());
}

function classifyMoveProject(a: Auftrag): MoveProjectKind {
  if (a.video || startsWithI(a.auftragNr) || startsWithI(a.projektNo) || startsWithI(a.format)) {
    return "video";
  }

  if (!a.sourceFilename && !a.auftragPdfPath && !a.projectInfoPdfPath) {
    return "manual";
  }

  return "regular";
}

function displayProjectRef(a: Auftrag): string {
  return a.auftragNr || a.projektNo || a.projektname || "tanpa nomor";
}

function buildMoveConfirmMessage(
  items: Auftrag[],
  targetStatus: string,
): React.ReactNode {
  const targetLabel = STATUS_LABEL[targetStatus] || targetStatus;

  if (items.length === 1) {
    const item = items[0];
    const ref = displayProjectRef(item);
    const kind = classifyMoveProject(item);

    if (kind === "video") {
      return (
        <>
          Project Auftrag Video dengan nomor = <strong>{`"${ref}"`}</strong> akan dipindahkan ke{" "}
          <strong>{targetLabel}</strong>.
          <br />
          <br />
          Project ini terdeteksi berasal dari project format video. Pastikan tujuan status sudah benar
          sebelum data dipindahkan.
        </>
      );
    }

    if (kind === "manual") {
      return (
        <>
          Project Auftrag Manual dengan nomor = <strong>{`"${ref}"`}</strong> akan dipindahkan ke{" "}
          <strong>{targetLabel}</strong>.
          <br />
          <br />
          Project ini terdeteksi berasal dari Input Manual, yang tidak memiliki source filename/path PDF.
          Pastikan data ini memang perlu dipindahkan & status tujuan sudah benar.
        </>
      );
    }

    return (
      <>
        Project Auftrag dengan nomor = <strong>{`"${ref}"`}</strong> akan dipindahkan ke{" "}
        <strong>{targetLabel}</strong>.
        <br />
        <br />
        Project ini terdeteksi berasal dari proses Extract PDF. Pastikan status tujuan sudah benar
        sebelum data dipindahkan.
      </>
    );
  }

  const counts = items.reduce(
    (acc, item) => {
      acc[classifyMoveProject(item)] += 1;
      return acc;
    },
    { regular: 0, video: 0, manual: 0 } as Record<MoveProjectKind, number>,
  );

  return (
    <>
      Anda akan memindahkan <strong>{items.length}</strong> project ke{" "}
      <strong>{targetLabel}</strong>.
      <br />
      <br />
      Ringkasan kategori:
      <br />
      - {counts.regular} Project biasa hasil Extract PDF
      <br />
      - {counts.video} Project format Video
      <br />
      - {counts.manual} Project dari Input Manual
      <br />
      <br />
      Lanjutkan hanya jika semua pilihan dan status tujuan sudah benar.
    </>
  );
}

type ProjectColorMetrics = {
  hue: number;
  saturation: number;
  luminance: number;
};

const NAMED_PROJECT_COLORS: Record<string, string> = {
  red: "#EF4444",
  orange: "#F97316",
  amber: "#F59E0B",
  yellow: "#EAB308",
};

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function projectColorMetrics(color: string | null | undefined): ProjectColorMetrics | null {
  const c = color?.trim().toLowerCase();
  if (!c) return null;

  const normalized = NAMED_PROJECT_COLORS[c] ?? c;
  const hex = normalized.match(/^#([0-9a-f]{6})$/i);
  if (!hex) return null;

  const raw = hex[1];
  const r8 = parseInt(raw.slice(0, 2), 16);
  const g8 = parseInt(raw.slice(2, 4), 16);
  const b8 = parseInt(raw.slice(4, 6), 16);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);

  let hue = 0;
  if (max !== min) {
    if (max === r) hue = ((g - b) / (max - min)) % 6;
    else if (max === g) hue = (b - r) / (max - min) + 2;
    else hue = (r - g) / (max - min) + 4;
    hue = Math.round(hue * 60);
    if (hue < 0) hue += 360;
  }

  const toLinear = (v: number) => {
    const srgb = v / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };

  const saturation = max === 0 ? 0 : (max - min) / max;
  const luminance = 0.2126 * toLinear(r8) + 0.7152 * toLinear(g8) + 0.0722 * toLinear(b8);
  return { hue, saturation, luminance };
}

function isWarningLikeProjectColor(color: string | null | undefined): boolean {
  const metrics = projectColorMetrics(color);
  if (!metrics) return false;
  return metrics.saturation > 0.25 && (metrics.hue <= 65 || metrics.hue >= 345);
}

function toBaliWarningTone(
  rowColor: string | null | undefined,
) {
  const metrics = projectColorMetrics(rowColor);
  const isNearWarningHue = metrics
    ? metrics.saturation > 0.25 && hueDistance(metrics.hue, 0) <= 48
    : false;
  const isDarkOrDeep = metrics
    ? metrics.luminance < 0.22 || (metrics.saturation > 0.45 && metrics.luminance < 0.32)
    : false;
  const isLightOrPastel = metrics
    ? metrics.luminance > 0.52 || metrics.saturation < 0.28
    : false;
  const level: "dark" | "light" | "neutral" = isDarkOrDeep
    ? "dark"
    : isLightOrPastel || isNearWarningHue
      ? "light"
      : "neutral";

  if (level === "dark") {
    return {
      text: "text-[#7f1d1d] dark:text-[#ff6b6b]",
      focus: "focus:ring-red-500/50",
      icon: "drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)] dark:drop-shadow-[0_0_5px_rgba(248,113,113,0.65)]",
      lift: "[text-shadow:0_1px_0_rgba(255,255,255,0.45),0_0_1px_rgba(127,29,29,0.35)] dark:[text-shadow:0_1px_1px_rgba(0,0,0,0.9),0_0_6px_rgba(248,113,113,0.45)]",
    };
  }

  if (level === "light") {
    return {
      text: "text-[#7f1d1d] dark:text-[#ff6b6b]",
      focus: "focus:ring-red-600/55",
      icon: "drop-shadow-[0_0_1px_rgba(127,29,29,0.45)] dark:drop-shadow-[0_0_3px_rgba(248,113,113,0.35)]",
      lift: "[text-shadow:0_0_1px_rgba(127,29,29,0.35)] dark:[text-shadow:0_1px_1px_rgba(0,0,0,0.65)]",
    };
  }

  return {
    text: "text-[#7f1d1d] dark:text-[#ff6b6b]",
    focus: "focus:ring-red-500/40",
    icon: "drop-shadow-[0_0_1px_rgba(127,29,29,0.45)] dark:drop-shadow-[0_0_3px_rgba(248,113,113,0.35)]",
    lift: "[text-shadow:0_0_1px_rgba(127,29,29,0.35)] dark:[text-shadow:0_1px_1px_rgba(0,0,0,0.65)]",
  };
}

function createManualAuftragDraft(status: "AUFTRAG" | "PROJECT_INFO" = "AUFTRAG"): Auftrag {
  const isProjectInfo = status === "PROJECT_INFO";
  return {
    id: "__manual_input__",
    auftragNr: "",
    projektNo: "",
    projektort: "",
    projektname: "",
    adresse: "",
    bereichsleitung: "",
    prioritaet: "normal",
    projekttyp: "Standardprojekt",
    schwierigkeitsgrad: "mittel",
    messverfahren: "",
    cadSystem: "",
    aufnahmeVon: null,
    aufnahmeBis: null,
    datenToAsia: null,
    datenFromAsia: null,
    datenabgabe: null,
    budgetBL: 0,
    budgetPL: 0,
    budgetDS: 0,
    budgetMMU: 0,
    budget3D: 0,
    budget2D: 0,
    coordinator: "",
    format: "",
    lod: "",
    hoursTotal: 0,
    collum: 0,
    timeNeeded: 0,
    kelebihan: 0,
    spareRegister: null,
    bemerkungen: "",
    titelblat: "",
    hotlink: "",
    video: false,
    tanggalMulai: null,
    specialistAtap: "",
    specialistFenster: "",
    specialistUmgebung: "",
    specialistTangga: "",
    specialistStahl: "",
    specialistPipa: "",
    specialistLantai: "",
    highlightInfo: "",
    postScript: "",
    overtimeNote: "",
    overdateNote: "",
    docType: isProjectInfo ? "project_info" : "auftrag",
    sourceFilename: null,
    rowColor: null,
    coordinatorManual: "",
    ket: "",
    confidenceJson: "{}",
    completedAt: null,
    status,
    linkedProjectId: null,
    linkedProject: null,
    auftragPdfPath: null,
    projectInfoPdfPath: null,
    piUploadedAt: null,
  };
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function AuftraegePage() {
  const router = useRouter();
  const [auftraege,          setAuftraege]          = useState<Auftrag[]>([]);
  const [loading,            setLoading]            = useState(true);
  const [error,              setError]              = useState("");
  const [infoMessage,        setInfoMessage]        = useState("");

  // Auto-dismiss toast setelah 4 detik
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(""), 4000); return () => clearTimeout(t); }, [error]);
  useEffect(() => { if (!infoMessage) return; const t = setTimeout(() => setInfoMessage(""), 4000); return () => clearTimeout(t); }, [infoMessage]);
  const [deleteTarget,       setDeleteTarget]       = useState<string | null>(null);
  const [pendingMove,        setPendingMove]        = useState<PendingMove | null>(null);
  const [lateInfoTarget,     setLateInfoTarget]     = useState<Auftrag | null>(null);
  const [selectedId,         setSelectedId]         = useState<string | null>(null);
  const [activeTab,          setActiveTab]          = useState<TabKey>("AUFTRAG");
  // Search inline dihapus — gunakan Ctrl+K Command Palette saja (single
  // source of truth, sesuai pola webapp).
  // Filter state per tab proses — filter Auftrag/Ready/dst. tidak saling menimpa.
  const [filtersByTab, setFiltersByTab] = useState<Record<TabKey, AuftragFilterState>>(createFiltersByTab);
  const [showLateOnly,       setShowLateOnly]       = useState(false);
  const [density,            setDensity]            = useState<Density>("comfortable");
  const [extractOpen,        setExtractOpen]        = useState(false);
  const [manualInputOpen,    setManualInputOpen]    = useState(false);
  const [manualInputStatus,  setManualInputStatus]  = useState<"AUFTRAG" | "PROJECT_INFO">("AUFTRAG");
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
  // Panel Team Staffing & Column Distribution (slide-over kanan). Dibuka dari
  // context-menu project → entry-point per-project, bukan dropdown global.
  const [staffingTarget,     setStaffingTarget]     = useState<{ auftragId: string; title: string } | null>(null);
  // Column visibility toggle — Set of column keys yang di-hide. Persist per
  // tab di localStorage (sama pola dengan webapp TableViewControls).
  const [hiddenCols,         setHiddenCols]         = useState<Set<string>>(new Set());
  const [colMenuOpen,        setColMenuOpen]        = useState(false);
  // Dropdown split-button "buat data" (Extract PDF utama + Input manual).
  const [createMenuOpen,     setCreateMenuOpen]     = useState(false);


  const selectedAuftrag = useMemo(
    () => (selectedId ? auftraege.find((a) => a.id === selectedId) ?? null : null),
    [selectedId, auftraege],
  );
  const filters = filtersByTab[activeTab] ?? EMPTY_AUFTRAG_FILTERS;
  const setActiveTabFilters = useCallback((next: AuftragFilterState) => {
    setFiltersByTab((prev) => ({
      ...prev,
      [activeTab]: next,
    }));
  }, [activeTab]);
  const pendingMoveItems = useMemo(
    () => pendingMove
      ? pendingMove.ids
          .map((id) => auftraege.find((a) => a.id === id))
          .filter((a): a is Auftrag => Boolean(a))
      : [],
    [pendingMove, auftraege],
  );

  // Panel staffing & panel edit sama-sama slide-over kanan (lebar sama) → cegah
  // keduanya terbuka bersamaan agar tidak saling menutupi. Membuka salah satu
  // menutup yang lain.
  useEffect(() => { if (selectedId) setStaffingTarget(null); }, [selectedId]);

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
    [...new Set(auftraege.map((a) => koordOf(a)).filter(Boolean))].sort(), [auftraege]);

  const filtered = useMemo(() => {
    const statusSet = new Set(filters.processStatuses.length > 0 ? filters.processStatuses : [activeTab]);
    let list = auftraege.filter((a) => statusSet.has(a.status));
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
      list = list.filter((a) => set.has(koordOf(a)));
    }
    if (filters.docType) {
      list = list.filter((a) => (a.docType || "auftrag") === filters.docType);
    }
    if (filters.dateFrom || filters.dateTo) {
      const fromMs = filters.dateFrom ? new Date(filters.dateFrom + "T00:00:00").getTime() : null;
      const toMs = filters.dateTo ? new Date(filters.dateTo + "T23:59:59").getTime() : null;
      list = list.filter((a) => {
        const value = a[filters.dateField];
        if (!value) return false;
        const t = new Date(value).getTime();
        if (isNaN(t)) return false;
        if (fromMs !== null && t < fromMs) return false;
        if (toMs !== null && t > toMs) return false;
        return true;
      });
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

  // Kolom config-driven (replika webapp) per status, di-filter hiddenCols.
  // Wajib dibuat SEBELUM sorted/currentSort supaya sort lama bisa divalidasi
  // terhadap kolom aktif.
  const tableCols = useMemo(
    () => columnsForStatus(activeTab).filter((c) => !hiddenCols.has(String(c.key))),
    [activeTab, hiddenCols],
  );

  // Sort aman: pastikan sortField selalu ada di kolom aktif.
  // Ini mencegah error saat pindah dari SELESAI -> PROJECT_INFO,
  // karena completedAt hanya ada di tab SELESAI.
  const currentSort = useMemo(() => {
    const colIds = new Set(tableCols.map((c) => String(c.key)));

    if (sortField && colIds.has(sortField)) {
      return { field: sortField, dir: sortDir };
    }

    const fallback = getDefaultSort(activeTab);

    if (fallback.field && colIds.has(fallback.field)) {
      return fallback;
    }

    const firstSortable = tableCols.find((c) =>
      isSortable(activeTab, String(c.key))
    );

    if (firstSortable) {
      return {
        field: String(firstSortable.key),
        dir: "asc" as const,
      };
    }

    return null;
  }, [tableCols, sortField, sortDir, activeTab]);

  // Sinkronkan state sort ke sort yang valid.
  // useEffect tetap diperlukan untuk menyimpan fallback ke state/localStorage,
  // tapi DataTable harus memakai currentSort langsung agar tidak error saat render pertama.
  useEffect(() => {
    if (!currentSort) return;

    if (currentSort.field !== sortField || currentSort.dir !== sortDir) {
      setSortField(currentSort.field);
      setSortDir(currentSort.dir);

      try {
        localStorage.setItem(
          sortStorageKey(activeTab),
          JSON.stringify(currentSort)
        );
      } catch {
        // ignore
      }
    }
  }, [currentSort, sortField, sortDir, activeTab]);

  // `sorted` = order kanonik yang sudah memakai currentSort aman.
  const sorted = useMemo(() => {
    if (!currentSort) return filtered;

    return [...filtered].sort((a, b) =>
      compareAuftrag(a, b, currentSort.field, currentSort.dir)
    );
  }, [filtered, currentSort]);

  // Nilai sort per kolom (untuk DataTable sortingFn): date→Date, number→Number,
  // string→string; empty→null (di-handle empties-last oleh DataTable). Setara
  // compareAuftrag.
  const sortValueOf = useCallback((col: Col, a: Auftrag): string | number | Date | null => {
    if (String(col.key) === "selisihMulai") return getSelisihMulaiDays(a);
    const v = (a as unknown as Record<string, unknown>)[String(col.key)];
    if (v === null || v === undefined || v === "") return null;
    const t = getColumnType(String(col.key));
    if (t === "date") { const d = new Date(String(v)); return isNaN(d.getTime()) ? null : d; }
    if (t === "number") { const n = Number(v); return isNaN(n) ? null : n; }
    return String(v);
  }, []);

  // Kolom DataTable (tanstack) — di-derive dari tableCols + sel khusus.
  const dtColumns = useMemo<DTColumn<Auftrag>[]>(() => {
    return tableCols.map((col): DTColumn<Auftrag> => {
      const key = String(col.key);
      const common = {
        id: key,
        header: col.label,              // "" untuk single-col group → merge vertikal
        group: col.group,
        width: col.width,
        pin: STICKY_KEYS.has(key),
        sortable: isSortable(activeTab, key),
        sortValue: (a: Auftrag) => sortValueOf(col, a),
      };
      
      if (key === "auftragNr") {
        return {
          ...common,
          cell: (a) => {
            return (
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono text-xs font-semibold ${
                    savingId === a.id ? "opacity-50" : ""
                  }`}
                  style={{ color: "var(--text-primary)" }}
                >
                  {a.auftragNr}
                </span>

                {a.auftragPdfPath && (
                  <a
                    href={a.auftragPdfPath}
                    target="_blank"
                    rel="noreferrer"
                    title="Auftrag PDF"
                    onClick={(e) => e.stopPropagation()}
                    className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    style={{ color: "var(--text-disabled)" }}
                  >
                    <PdfIcon />
                  </a>
                )}

                {a.projectInfoPdfPath && (
                  <a
                    href={a.projectInfoPdfPath}
                    target="_blank"
                    rel="noreferrer"
                    title="Project Info PDF"
                    onClick={(e) => e.stopPropagation()}
                    className="text-violet-300 hover:text-violet-600"
                  >
                    <PdfIcon />
                  </a>
                )}
              </div>
            );
          },
        };
      }  

      if (key === "projektname") {
        return { ...common, cell: (a) => (
          <TruncTip label={a.projektname} className="text-xs font-medium" style={{ color: "var(--text-primary)", maxWidth: (col.width ?? 100) - 24 }} />
        ) };
      }
      if (key === "coordinator") {
        return { ...common, cell: (a) => (
          <TruncTip label={koordOf(a)} className="text-xs" style={{ color: "var(--text-secondary)", maxWidth: (col.width ?? 100) - 24 }} />
        ) };
      }
      if (key === "datenToAsia") {
        return {
          ...common,
          align: "center",
          cell: (a) => {
            if (!a.datenToAsia) {
              return (
                <span style={{ color: "var(--text-disabled)" }}>
                  –
                </span>
              );
            }

            if (isProjectInfoDeadlineDueOrLate(a)) {
              const tone = toBaliWarningTone(a.rowColor);
              return (
                <button
                  type="button"
                  className={`inline-flex w-full items-center justify-center gap-1.5 rounded px-1 py-0.5 font-mono text-xs font-extrabold ${tone.text} transition-colors hover:bg-red-500/10 focus:outline-none focus:ring-2 ${tone.focus}`}
                  title={projectInfoDeadlineTitle(a)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLateInfoTarget(a);
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-3 w-3 shrink-0 ${tone.icon} motion-safe:animate-pulse`}
                    aria-hidden="true"
                  >
                    <path
                      fill="currentColor"
                      d="M12 2 1 21h22L12 2Zm0 6.5c.55 0 1 .45 1 1v5c0 .55-.45 1-1 1s-1-.45-1-1v-5c0-.55.45-1 1-1Zm0 10.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5Z"
                    />
                  </svg>

                  <span className={tone.lift}>{fmtDate(a.datenToAsia)}</span>
                </button>
              );
            }

            if (isPiLate(a)) {
              return (
                <span className="inline-flex items-center gap-1">
                  <span className="font-mono text-xs font-semibold text-amber-600">
                    {fmtDate(a.datenToAsia)}
                  </span>
                  <span className="rounded bg-amber-500/20 px-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                    +{piLateDays(a)}d
                  </span>
                </span>
              );
            }

            return (
              <span
                className="font-mono text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                {fmtDate(a.datenToAsia)}
              </span>
            );
          },
        };
      }

      if (key === "hoursTotal") {
        return { ...common, align: "right", cell: (a) => {
          const overtime = isOvertime(a);
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span className={`font-mono text-xs font-semibold ${overtime ? "text-red-600" : ""}`} style={!overtime ? { color: "var(--text-secondary)" } : {}}>
                {a.hoursTotal > 0 ? `${a.hoursTotal}h` : <span style={{ color: "var(--text-disabled)" }}>–</span>}
              </span>
              <div className="flex gap-1">
                {overtime && <span className="rounded text-[10px] font-bold leading-none px-1 py-0.5 bg-red-500/20 text-red-700 dark:text-red-300">OT</span>}
              </div>
            </div>
          );
        } };
      }
      if (key === "highlightInfo") {
        return {
          ...common,
          cell: (a) => {
            const value = a.highlightInfo?.trim();

            return value ? (
              <TruncTip
                label={value}
                className="text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                {value}
              </TruncTip>
            ) : (
              <span style={{ color: "var(--text-disabled)" }} className="text-xs">
                –
              </span>
            );
          },
        };
      }
      if (key === "completedAt") {
        return { ...common, align: "center", cell: (a) => a.completedAt ? (
          <span className="inline-flex items-center gap-1 font-mono text-xs text-emerald-700 dark:text-emerald-400">
            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
            {fmtDate(a.completedAt)}
          </span>
        ) : <span className="font-mono text-xs" style={{ color: "var(--text-disabled)" }}>–</span> };
      }
      if (key === "selisihMulai") {
        return {
          ...common,
          align: "right",
          cell: (a) => {
            const days = getSelisihMulaiDays(a);
            if (days === null) return <span style={{ color: "var(--text-disabled)" }}>-</span>;
            return (
              <span
                className={`font-mono text-xs font-semibold ${days < 0 ? "text-red-600 dark:text-red-400" : ""}`}
                style={days < 0 ? undefined : { color: "var(--text-secondary)" }}
                title="Tanggal Mulai - To Bali"
              >
                {days} hari
              </span>
            );
          },
        };
      }
      // Generic by type
      const align: "left" | "center" | "right" = col.type === "number" ? "right" : (col.type === "date" || col.type === "boolean") ? "center" : "left";
      return { ...common, align, cell: (a) => {
        const raw = a[col.key as keyof Auftrag];
        if (col.type === "boolean") return raw ? <span className="text-emerald-600 font-bold">✓</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
        if (col.type === "date") { const v = raw as string | null; return v ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{fmtDate(v)}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>; }
        if (col.type === "number") return (raw !== null && raw !== undefined && Number(raw) !== 0) ? <span className="font-mono text-xs" style={{ color: "var(--text-secondary)" }}>{String(raw)}</span> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
        const s = raw === null || raw === undefined ? "" : String(raw);
        return s ? <TruncTip label={s} className="text-xs" style={{ color: "var(--text-secondary)", maxWidth: (col.width ?? 100) - 24 }} /> : <span style={{ color: "var(--text-disabled)" }}>–</span>;
      } };
    });
  }, [tableCols, activeTab, savingId, sortValueOf]);

  // Background + className per baris (untuk DataTable rowBackground/rowClassName).
  const tintBg = (c: string, pct?: string) => `color-mix(in srgb, ${c} ${pct ?? "var(--row-tint-mix)"}, var(--bg-elevated))`;
  const rowTintPct = (c: string, active = false) => isWarningLikeProjectColor(c) ? (active ? "16%" : "12%") : undefined;
  const rowBackground = useCallback((a: Auftrag, idx: number): string => {
    // Focused & selected: darkened version of row color (sama seperti hover tapi lebih kuat)
    if (a.id === focusedId) return a.rowColor ? tintBg(a.rowColor, rowTintPct(a.rowColor, true)) : "var(--bg-elevated)";
    if (a.id === selectedId) return a.rowColor ? tintBg(a.rowColor, rowTintPct(a.rowColor, true)) : "var(--bg-elevated)";
    if (a.rowColor) return tintBg(a.rowColor, rowTintPct(a.rowColor));
    return "var(--bg-elevated)";
  }, [focusedId, selectedId]);
  const rowClassNameFn = useCallback((a: Auftrag): string => {
    // focused: brightness-85 (lebih gelap dari hover brightness-95), tanpa border warna
    // selected: brightness-90 + border kiri BIRU (aksen seleksi seirama website)
    const dim = a.id === focusedId
      ? "brightness-85"
      : a.id === selectedId
      ? "brightness-90"
      : "hover:brightness-95";
    const border = a.id === focusedId
      ? "border-l-[3px] border-l-[var(--text-primary)]/60"
      : a.id === selectedId
      ? "border-l-[3px] border-l-blue-500"
      : isOvertime(a) ? "border-l-[3px] border-l-red-500"
      : isProjectInfoDeadlineDueOrLate(a) ? "border-l-[3px] border-l-red-400"
      : isPiLate(a) ? "border-l-[3px] border-l-amber-300"
      : "border-l-[3px] border-l-transparent";
    return `group ${dim} ${border}`;
  }, [focusedId, selectedId]);

  // (Sort header di-handle DataTable via onSortChange → update sortField/Dir +
  //  persist localStorage. Lihat invocation DataTable di bawah.)

  // ── Handlers ─────────────────────────────────────────────────────────────────

  // Primitive: PUT patch ke server + update state, TANPA record undo. Dipakai
  // oleh handleSave/move untuk apply + oleh undo/redo functions untuk replay.
  const applyPatch = useCallback(async (id: string, patch: Record<string, unknown>) => {
    const url = `/api/auftraege/${id}`;

    const res = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });

    if (!res.ok) {
      const text = await res.text();

      let message = text;

      try {
        const json = JSON.parse(text);
        message = json.detail || json.error || text;
      } catch {
        // response bukan JSON
      }

      console.error("PUT failed detail:", {
        url,
        status: res.status,
        statusText: res.statusText,
        body: message,
        patch,
      });

      throw new Error(`PUT failed: ${res.status} ${message}`);
    }

    const updated = await res.json();

    setAuftraege((list) =>
      list.map((a) => (a.id === id ? updated : a))
    );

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

  const restoreDeletedAuftraege = useCallback(async (rows: Auftrag[]) => {
    if (rows.length === 0) return;
    const r = await fetch("/api/auftraege/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
    });

    if (!r.ok) {
      const msg = await r.json().catch(() => ({}));
      throw new Error(msg.detail || msg.error || `Gagal restore Auftrag (HTTP ${r.status}).`);
    }

    const payload = await r.json() as { restored?: Auftrag[] };
    const restored = payload.restored ?? rows;
    setAuftraege((list) => {
      const restoredIds = new Set(restored.map((row) => row.id));
      return [...restored, ...list.filter((row) => !restoredIds.has(row.id))];
    });
    setInfoMessage(`${restored.length} order dikembalikan.`);
  }, []);

  const deleteAuftraegeByIds = useCallback(async (ids: string[]) => {
    const deleted: string[] = [];
    const failed: string[] = [];

    for (const id of ids) {
      const r = await fetch(`/api/auftraege/${id}`, { method: "DELETE" });
      if (r.ok) deleted.push(id); else failed.push(id);
    }

    if (deleted.length) {
      setAuftraege((list) => list.filter((a) => !deleted.includes(a.id)));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of deleted) next.delete(id);
        return next;
      });
      if (deleted.includes(selectedId ?? "")) setSelectedId(null);
    }

    return { deleted, failed };
  }, [selectedId]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      const r = await fetch(`/api/auftraege/${deleteTarget}`, { method: "DELETE" });
      // WAJIB cek r.ok: kalau server gagal (auth/FK/transient) tapi kita tetap
      // hapus dari state lokal → "ghost delete" (hilang di UI, masih di DB) →
      // extract berikutnya salah deteksi duplikat. Hanya update state kalau sukses.
      if (!r.ok) {
        const msg = await r.json().catch(() => ({}));
        setError(msg.error || `Gagal menghapus (HTTP ${r.status}).`);
        setDeleteTarget(null);
        return;
      }
      setAuftraege((prev) => prev.filter((a) => a.id !== deleteTarget));
      if (selectedId === deleteTarget) setSelectedId(null);
    } catch { setError("Gagal menghapus — koneksi/server error."); }
    setDeleteTarget(null);
  }, [deleteTarget, selectedId]);

  const handleDeleteWithUndo = useCallback(async () => {
    if (!deleteTarget) return;
    const snapshot = auftraege.find((a) => a.id === deleteTarget);
    if (!snapshot) {
      setDeleteTarget(null);
      return;
    }

    try {
      const { deleted, failed } = await deleteAuftraegeByIds([deleteTarget]);
      if (failed.length > 0 || deleted.length === 0) {
        setError("Gagal menghapus order di server.");
        setDeleteTarget(null);
        return;
      }

      setInfoMessage("1 order dihapus.");
      pushAction({
        label: `Hapus ${snapshot.auftragNr || snapshot.projektname || "order"}`,
        undo: async () => {
          await restoreDeletedAuftraege([snapshot]);
        },
        redo: async () => {
          const res = await deleteAuftraegeByIds([snapshot.id]);
          if (res.failed.length > 0 || res.deleted.length === 0) throw new Error("Gagal redo hapus order.");
          setInfoMessage("1 order dihapus.");
        },
      });
    } catch {
      setError("Gagal menghapus - koneksi/server error.");
    }

    setDeleteTarget(null);
  }, [auftraege, deleteTarget, deleteAuftraegeByIds, restoreDeletedAuftraege]);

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

    // Capture status lama per id untuk undo sebelum mutasi.
    const oldStatuses = new Map<string, string>();
    for (const id of ids) {
      const a = auftraege.find((x) => x.id === id);
      if (a) oldStatuses.set(id, a.status);
    }

    setBulkMoving(true);
    setError("");

    try {
      // Sequential PUT — Prisma SQLite lebih aman untuk write berurutan.
      const results: Auftrag[] = [];

      for (const id of ids) {
        const r = await fetch(`/api/auftraege/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: newStatus,
            docType: newStatus === "AUFTRAG" ? "auftrag" : "project_info",
          }),
        });

        if (!r.ok) {
          const err = await r.json().catch(() => ({}));
          throw new Error(err.error || `Gagal memindahkan ke ${STATUS_LABEL[newStatus] || newStatus}.`);
        }

        results.push(await r.json());
      }

      setAuftraege((list) =>
        list.map((a) => {
          const updated = results.find((r) => r.id === a.id);
          return updated ?? a;
        })
      );

      setSelectedIds(new Set());
      setContextMenu(null);

      setInfoMessage(
        `${results.length} order dipindahkan ke ${STATUS_LABEL[newStatus] || newStatus}.`
      );

      pushAction({
        label: `Pindah ${ids.length} order ke ${STATUS_LABEL[newStatus] || newStatus}`,
        undo: async () => {
          for (const id of ids) {
            const old = oldStatuses.get(id);
            if (old) {
              await applyPatch(id, {
                status: old,
                docType: old === "AUFTRAG" ? "auftrag" : "project_info",
              });
            }
          }
        },
        redo: async () => {
          for (const id of ids) {
            await applyPatch(id, {
              status: newStatus,
              docType: newStatus === "AUFTRAG" ? "auftrag" : "project_info",
            });
          }
        },
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBulkMoving(false);
    }
  }, [auftraege, applyPatch]);

  const requestMoveAuftraegeToStatus = useCallback((ids: string[], newStatus: string) => {
    if (ids.length === 0) return;
    setPendingMove({ ids: [...ids], targetStatus: newStatus });
    setContextMenu(null);
  }, []);

  const handleConfirmMove = useCallback(() => {
    if (!pendingMove) return;
    const { ids, targetStatus } = pendingMove;
    setPendingMove(null);
    void moveAuftraegeToStatus(ids, targetStatus);
  }, [pendingMove, moveAuftraegeToStatus]);

  const handleBulkMove = useCallback((newStatus: string) => {
    requestMoveAuftraegeToStatus(Array.from(selectedIds), newStatus);
  }, [selectedIds, requestMoveAuftraegeToStatus]);

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`Hapus ${selectedIds.size} order? Tindakan ini tidak bisa di-undo.`)) return;
    setBulkMoving(true); setError("");
    const ids = Array.from(selectedIds);
    try {
      // Hanya hapus dari state lokal id yang BENAR-BENAR sukses di server
      // (cek r.ok) — hindari ghost delete yang bikin salah deteksi duplikat.
      const deleted: string[] = [];
      const failed: string[] = [];
      for (const id of ids) {
        const r = await fetch(`/api/auftraege/${id}`, { method: "DELETE" });
        if (r.ok) deleted.push(id); else failed.push(id);
      }
      setAuftraege((list) => list.filter((a) => !deleted.includes(a.id)));
      setSelectedIds(new Set());
      if (failed.length) setError(`${failed.length} dari ${ids.length} gagal dihapus di server (masih ada di DB).`);
      else setInfoMessage(`${ids.length} order dihapus.`);
    } catch (err) { setError((err as Error).message); }
    finally { setBulkMoving(false); }
  }, [selectedIds]);

  const handleBulkDeleteWithUndo = useCallback(async (targetIds?: string[]) => {
    const ids = targetIds ?? Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!confirm(`Hapus ${ids.length} order? Tindakan ini bisa di-undo.`)) return;

    const snapshots = auftraege.filter((a) => ids.includes(a.id));
    if (snapshots.length === 0) return;

    setBulkMoving(true);
    setError("");

    try {
      const { deleted, failed } = await deleteAuftraegeByIds(ids);
      if (failed.length) {
        setError(`${failed.length} dari ${ids.length} gagal dihapus di server (masih ada di DB).`);
      }
      if (deleted.length === 0) return;

      const deletedSnapshots = snapshots.filter((row) => deleted.includes(row.id));
      setInfoMessage(`${deleted.length} order dihapus.`);
      pushAction({
        label: `Hapus ${deleted.length} order`,
        undo: async () => {
          await restoreDeletedAuftraege(deletedSnapshots);
        },
        redo: async () => {
          const res = await deleteAuftraegeByIds(deletedSnapshots.map((row) => row.id));
          if (res.failed.length > 0 || res.deleted.length === 0) throw new Error("Gagal redo hapus order.");
          setInfoMessage(`${res.deleted.length} order dihapus.`);
        },
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBulkMoving(false);
    }
  }, [auftraege, deleteAuftraegeByIds, restoreDeletedAuftraege, selectedIds]);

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
        coordinator: koordOf(a),
        rowColor: a.rowColor ?? null,
      }));
    if (rows.length === 0) return;
    const ok = await copyRowsForExcel(rows, activeTab);
    if (ok) {
      setInfoMessage(`✓ ${rows.length} baris tersalin — paste (Ctrl+V) di Excel`);
    } else {
      setError("✕ Gagal menyalin ke clipboard");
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
      const d = localStorage.getItem("auftraege:density");
      if (d === "compact" || d === "comfortable" || d === "spacious") setDensity(d);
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

  // ── Jump & highlight: scroll ke baris ditangani DataTable (prop focusId);
  //    di sini cukup clear highlight setelah 2.8 detik.
  useEffect(() => {
    if (!focusedId) return;
    const t = setTimeout(() => setFocusedId(null), 2800);
    return () => clearTimeout(t);
  }, [focusedId]);

  // ── Render ───────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="auftraege-app flex h-full flex-col">
      {/* Topbar skeleton — tinggi & layout sama dengan topbar asli */}
      <div
        className="flex items-center gap-3 border-b px-4 py-2"
        style={{ background: "var(--bg-sidebar)", borderColor: "var(--border)" }}
      >
        <div className="flex items-center gap-1">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-7 w-20 animate-pulse rounded-md" style={{ background: "var(--bg-muted)", animationDelay: `${i*40}ms` }} />
          ))}
        </div>
        {/* SATU bar: tool ikon ringkas (Cari, ⋯) + tombol primary di kanan */}
        <div className="ml-auto flex items-center gap-1.5">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-7 w-7 animate-pulse rounded-md" style={{ background: "var(--bg-muted)", animationDelay: `${i*50}ms` }} />
          ))}
          <div className="h-7 w-28 animate-pulse rounded-md" style={{ background: "var(--bg-muted)" }} />
        </div>
      </div>
      {/* Table skeleton — full-bleed (tanpa card, menyatu ke tepi) */}
      <div className="min-h-0 flex-1 space-y-px overflow-hidden p-2">
        {[...Array(14)].map((_, i) => (
          <div key={i} className="h-9 animate-pulse rounded" style={{ background: "var(--bg-subtle)", animationDelay: `${i*40}ms` }} />
        ))}
      </div>
    </div>
  );

  const lateInfoOffset = lateInfoTarget ? projectInfoDeadlineOffsetDays(lateInfoTarget) : null;
  const lateInfoIsMissed = lateInfoOffset !== null && lateInfoOffset < 0;
  const lateInfoDays = lateInfoTarget ? projectInfoDelayDays(lateInfoTarget) : 0;
  const lateInfoDescription = lateInfoIsMissed
    ? `Project Info belum ada & sudah lewat ${lateInfoDays} hari dari tgl deadline To Bali, mohon segera di follow up.`
    : `Project Info belum ada & deadline kedatangan hari ini, mohon di follow up agar tidak terlambat.`;
  const lateInfoStatus = lateInfoIsMissed
    ? `Sudah Lewat ${lateInfoDays} hari - belum tersedia`
    : "Sudah Hari H - belum tersedia";
  const lateInfoIconClass = "bg-red-500/15 text-red-600";
  const lateInfoDateClass = "text-red-600";
  const lateInfoButtonClass = "bg-red-600 hover:bg-red-700";

  return (
    <div className="auftraege-app flex h-full flex-col">

      {/* ── Sticky Topbar — SATU BAR ──
          Kiri: sheet tabs (status). Kanan (ringkas): Cari, Filter, Hanya Late,
          count, menu overflow "⋯" (Extract, Export, Undo/Redo, Kepadatan,
          Kolom), dan tombol primary "Input Project". Tidak ada baris toolbar
          terpisah → tabel mendapat ruang vertikal penuh = fokus utama.
          Bg pakai --bg-sidebar (= card) supaya tidak hitam pekat di dark mode. */}
      <header
        className="sticky top-0 z-30 flex items-center gap-3 border-b px-4 py-2"
        style={{ background: "var(--bg-sidebar)", borderColor: "var(--border)" }}
      >
        {/* Sheet tabs — desain disamakan dengan tab group halaman SPECIALIST
            LIST (rounded-t-lg + indikator border-bawah, nav-active-bg/text). */}
        <nav className="flex items-center gap-1 overflow-x-auto">
          {TABS.map(({ key, label }) => {
            const count = counts[key] || 0;
            const isActive = activeTab === key;
            const lateCount = key === "AUFTRAG"
              ? auftraege.filter((a) => a.status === "AUFTRAG" && isProjectInfoDeadlineDueOrLate(a)).length
              : key === "PROJECT_INFO"
                ? auftraege.filter((a) => a.status === "PROJECT_INFO" && isPiLate(a)).length : 0;
            return (
              <button
                key={key}
                onClick={() => { setActiveTab(key as TabKey); setSelectedId(null); }}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-t-lg px-3 py-2 text-xs font-medium transition-colors"
                style={isActive
                  ? { background: "var(--nav-active-bg)", color: "var(--nav-active-text)", borderBottom: "2px solid var(--nav-active-text)" }
                  : { color: "var(--text-muted)" }
                }
                onMouseEnter={(e) => { if (!isActive) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={(e) => { if (!isActive) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
              >
                {label}
                <span className="ml-1 text-[10px] tabular-nums" style={{ color: "var(--text-muted)" }}>{count}</span>
                {lateCount > 0 && (
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white">{lateCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Hitungan hasil + info seleksi — di kiri (dekat tab/konten), terpisah
            dari grup aksi di kanan supaya urutan aksi tetap rapi. */}
        <span className="tabular-nums whitespace-nowrap text-xs" style={{ color: "var(--text-muted)" }}>
          {selectedIds.size > 0 && (
            <>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                title="Batal pilih semua — klik kanan baris untuk aksi"
              >
                {selectedIds.size} dipilih
              </button>
              <span className="opacity-50 mx-1">·</span>
            </>
          )}
          {filtered.length}/{counts[activeTab] || 0}
        </span>

        {/* Right cluster — grup aksi: urutan Cari → Filter → Peringatan(Late) →
            Export → ⋯ → tombol buat-data. Ikon ringkas; tabel tetap fokus. */}
        <div className="ml-auto flex items-center gap-1.5 shrink-0 text-xs">
          {/* Cari (Ctrl+K) — icon-only */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Cari project / aksi (Ctrl+K)"
            className={ICON_BTN_CLS}
            style={SECONDARY_BTN_STYLE}
          >
            <SearchIcon />
          </button>
          {/* Filter (pill/dropdown ringkas) */}
          <TableFilters
            filters={filters}
            onChange={setActiveTabFilters}
            activeStatus={activeTab}
            bereichsOptions={allBereichs}
            formatOptions={allFormats}
            coordinatorOptions={allCoordinators}
          />
          {/* Hanya Late — toggle ringkas (dot merah saat aktif) */}
          <button
            onClick={() => setShowLateOnly((v) => !v)}
            title="Tampilkan hanya yang overdue / telat / overtime"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
              showLateOnly ? "border-red-500/50 bg-red-500/15" : "bg-[var(--card)] hover:bg-[var(--nav-hover-bg)]"
            }`}
            style={showLateOnly ? undefined : SECONDARY_BTN_STYLE}
          >
            <span className={`h-2 w-2 rounded-full ${showLateOnly ? "bg-red-500" : "bg-[var(--text-muted)] opacity-50"}`} />
          </button>
          {/* Export — aksi output, berdiri sendiri (sekunder) */}
          <button
            onClick={handleExportCSV}
            title="Export ke Excel (.xlsx)"
            className={SECONDARY_BTN_CLS}
            style={SECONDARY_BTN_STYLE}
          >
            <DownloadIcon /> Export
          </button>
          {/* Overflow "⋯" — Undo/Redo, Kepadatan, Kolom (yang lebih jarang) */}
          <div className="relative">
            <button
              onClick={() => setColMenuOpen((v) => !v)}
              title="Lainnya — Undo/Redo, kepadatan, kolom"
              className={`${ICON_BTN_CLS} relative`}
              style={SECONDARY_BTN_STYLE}
            >
              <DotsIcon />
              {hiddenCols.size > 0 && (
                <span className="absolute -right-1 -top-1 rounded-full bg-blue-600 px-1 text-[9px] font-bold text-white">{hiddenCols.size}</span>
              )}
            </button>
            {colMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setColMenuOpen(false)} />
                <div
                  className="absolute right-0 top-full z-40 mt-1 min-w-[240px] rounded-lg p-1.5 shadow-lg"
                  style={{ background: "var(--card)", border: "1px solid var(--border)" }}
                >
                  {/* Undo / Redo */}
                  <div className="px-2 py-1 text-[10px] uppercase tracking-wider opacity-50">Riwayat</div>
                  <div className="px-1 pb-0.5"><UndoRedoButtons /></div>
                  <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
                  {/* Kepadatan baris */}
                  <div className="px-2 py-1 text-[10px] uppercase tracking-wider opacity-50">Kepadatan</div>
                  <div className="mb-1 flex gap-1 px-2">
                    {([["compact", "Padat"], ["comfortable", "Sedang"], ["spacious", "Lega"]] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        onClick={() => setDensity(val)}
                        className="flex-1 rounded px-2 py-1 text-[11px] transition-colors"
                        style={density === val
                          ? { background: "var(--nav-active-bg)", color: "var(--nav-active-text)" }
                          : { color: "var(--text-secondary)" }}
                        onMouseEnter={(e) => { if (density !== val) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                        onMouseLeave={(e) => { if (density !== val) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
                  {/* Tampilkan/sembunyikan kolom (kecuali sticky NO + NAMA) */}
                  <div className="px-2 py-1 text-[10px] uppercase tracking-wider opacity-50">Tampilkan kolom</div>
                  <div className="max-h-52 overflow-y-auto">
                    {columnsForStatus(activeTab).map((c) => {
                      const key = String(c.key);
                      const locked = STICKY_KEYS.has(key);
                      const visible = !hiddenCols.has(key);
                      const labelText = c.label || c.group || key;
                      return (
                        <label
                          key={key}
                          className={`flex items-center gap-2 rounded px-2 py-1 text-xs transition-colors ${
                            locked ? "opacity-40 cursor-not-allowed" : "cursor-pointer hover:bg-[var(--nav-hover-bg)]"
                          }`}
                        >
                          <input type="checkbox" checked={visible} disabled={locked} onChange={() => toggleCol(key)} className="cursor-pointer accent-blue-600" />
                          <span className={visible ? "" : "opacity-50"}>{labelText}</span>
                          {locked
                            ? <span className="ml-auto text-[9px] opacity-50">wajib</span>
                            : <span className="ml-auto text-[9px] opacity-40">{c.group}</span>}
                        </label>
                      );
                    })}
                  </div>
                  {hiddenCols.size > 0 && (
                    <>
                      <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
                      <button
                        onClick={() => setHiddenCols(new Set())}
                        className="w-full rounded px-2 py-1 text-left text-xs text-blue-600 dark:text-blue-400 hover:bg-[var(--nav-hover-bg)] transition-colors"
                      >
                        Reset (tampilkan semua)
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          {/* Primary — "Buat data": split button. Klik badan = Extract PDF
              (aksi utama, paling sering). Caret ▾ = pilihan input (Extract dari
              PDF + Input project manual). Input manual hanya relevan di tab
              AUFTRAG / PROJECT_INFO → di tab lain tampil tombol Extract polos. */}
          {(activeTab === "AUFTRAG" || activeTab === "PROJECT_INFO") ? (
            <div className="relative inline-flex">
              <button
                type="button"
                onClick={() => setExtractOpen(true)}
                title="Extract PDF (Auftrag / Project Info, multi-file)"
                className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-l-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                <UploadIcon /> Extract PDF
              </button>
              <button
                type="button"
                onClick={() => setCreateMenuOpen((v) => !v)}
                title="Pilihan input data"
                aria-label="Pilihan input data"
                className="inline-flex h-7 items-center justify-center rounded-r-md border-l border-blue-500/50 bg-blue-600 px-1.5 text-white hover:bg-blue-700 transition-colors"
              >
                <ChevronDownIcon />
              </button>
              {createMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setCreateMenuOpen(false)} />
                  <div
                    className="absolute right-0 top-full z-40 mt-1 min-w-[210px] rounded-lg p-1 shadow-lg"
                    style={{ background: "var(--card)", border: "1px solid var(--border)" }}
                  >
                    <button
                      type="button"
                      onClick={() => { setExtractOpen(true); setCreateMenuOpen(false); }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-left transition-colors hover:bg-[var(--nav-hover-bg)]"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <UploadIcon /> Extract dari PDF
                      <span className="ml-auto rounded bg-blue-500/15 px-1 text-[9px] font-bold uppercase text-blue-700 dark:text-blue-300">utama</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(null);
                        setManualInputStatus(activeTab === "PROJECT_INFO" ? "PROJECT_INFO" : "AUFTRAG");
                        setManualInputOpen(true);
                        setCreateMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-left transition-colors hover:bg-[var(--nav-hover-bg)]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      <PlusIcon /> Input project manual
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setExtractOpen(true)}
              title="Extract PDF (Auftrag / Project Info, multi-file)"
              className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
            >
              <UploadIcon /> Extract PDF
            </button>
          )}
        </div>
      </header>

      {/* ── Banners (fixed, bottom-right) ── */}
      {error && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-50 dark:bg-red-950/80 px-4 py-2.5 text-sm text-red-700 dark:text-red-300 shadow-lg max-w-sm animate-slide-in-right">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError("")} className="shrink-0 text-xs text-red-400 hover:text-red-600" aria-label="Tutup">✕</button>
        </div>
      )}
      {infoMessage && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-100 dark:bg-emerald-950/80 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300 shadow-lg max-w-sm animate-slide-in-right">
          <span className="flex-1">{infoMessage}</span>
          <button onClick={() => setInfoMessage("")} className="shrink-0 text-xs text-emerald-400 hover:text-emerald-600" aria-label="Tutup">✕</button>
        </div>
      )}
      {/* Banner ringkasan late dihapus (makan space) — info late tetap tampil
          via badge angka amber di pill tab + indikator baris (titik warna,
          border-kiri, warna tanggal deadline). */}

      {/* (Tabs lama dihapus — pindah ke sticky topbar atas sebagai pill) */}

      {/* (Filter strip terpisah dihapus — semua tool kini di SATU bar header:
          Cari, Filter, Hanya Late, count, dan menu overflow "⋯" berisi Extract/
          Export/Undo-Redo/Kepadatan/Kolom. Tabel jadi fokus, ruang vertikal
          maksimal.) */}

      {/* (Bulk action toolbar dihapus — match webapp pattern:
          bulk operations dilakukan via right-click context menu yang sudah
          handle multi-row selection. User select rows dengan checkbox lalu
          right-click untuk Pindahkan/Copy/Hapus.) */}

      {/* ── Tabel — full-bleed (menyatu ke tepi, gaya halaman Planning) ──
          Tanpa .card: tidak ada bingkai melayang / sudut bulat. Pemisah datang
          dari border-b filter-strip di atas + grid antar-sel; tabel mengisi
          lebar & tinggi penuh → view lebih luas. Pakai border-separate +
          border-spacing-0 supaya per-cell border render benar. */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <DataTable<Auftrag>
          data={sorted}
          columns={dtColumns}
          rowKey={(a) => a.id}
          sort={currentSort ? { id: currentSort.field, dir: currentSort.dir } : null}
          
          onSortChange={(s) => {
            const next = s ? { field: s.id, dir: s.dir } : getDefaultSort(activeTab);
            setSortField(next.field);
            setSortDir(next.dir);
            try { localStorage.setItem(sortStorageKey(activeTab), JSON.stringify(next)); } catch { /* ignore */ }
          }}
          selectable
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleSelectAll={(checked) => setSelectedIds(checked ? new Set(sorted.map((a) => a.id)) : new Set())}
          rowBackground={rowBackground}
          rowClassName={rowClassNameFn}
          onRowClick={(a) => setSelectedId(selectedId === a.id ? null : a.id)}
          onRowContextMenu={(e, a) => handleRowContextMenu(e, a)}
          rowAttrs={(a) => ({ "data-row-id": a.id })}
          density={density}
          stickyLeftBase={40}
          focusId={focusedId}
          emptyState={
            <div className="py-24 text-center text-xs italic opacity-50">
              Belum ada order di <span className="font-medium not-italic opacity-80">{TABS.find((t) => t.key === activeTab)?.label}</span>.
            </div>
          }
        />
      </div>

      {/* ── Slide-over Detail Panel (webapp SideEditPanel pattern) ── */}
      {manualInputOpen && (
        <AuftragSlideOver
          mode="create"
          auftrag={createManualAuftragDraft(manualInputStatus)}
          onClose={() => setManualInputOpen(false)}
          onSaved={async () => {
            setActiveTab(manualInputStatus);
            await refetchAuftraege();
          }}
        />
      )}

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
          onConfirm={handleDeleteWithUndo}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* ── Right-click Context Menu ── */}
      {pendingMove && (
        <ConfirmDialog
          title="Pindahkan project?"
          message={buildMoveConfirmMessage(pendingMoveItems, pendingMove.targetStatus)}
          cancelLabel="Batal"
          confirmLabel="Ya, Pindahkan"
          confirmVariant="primary"
          onConfirm={handleConfirmMove}
          onCancel={() => setPendingMove(null)}
        />
      )}

      {contextMenu && (
        <AuftragContextMenu
          menu={contextMenu}
          currentStatus={activeTab}
          onMove={(ids, target) => requestMoveAuftraegeToStatus(ids, target)}
          onEdit={(id) => setSelectedId(id)}
          onPlanStaffing={(id, info) => {
            setSelectedId(null);
            setStaffingTarget({ auftragId: id, title: info.name || info.auftragNr || "Project" });
          }}
          onCopyExcel={(ids) => handleCopyExcel(ids)}
          onDelete={(ids) => {
            if (ids.length === 1) setDeleteTarget(ids[0]);
            else { void handleBulkDeleteWithUndo(ids); }
          }}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* ── Panel Team Staffing & Column Distribution (slide-over kanan) ── */}
      {staffingTarget && (
        <StaffingSlideOver
          auftragId={staffingTarget.auftragId}
          title={staffingTarget.title}
          backdrop
          onClose={() => setStaffingTarget(null)}
          onApplied={() => { void refetchAuftraege(); }}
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

      {lateInfoTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm" onClick={() => setLateInfoTarget(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="late-info-title"
            className="w-full max-w-md rounded-xl p-5 shadow-2xl"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${lateInfoIconClass}`}>
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0 3.75h.007v.008H12v-.008zM10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  </svg>
                </span>
                <div>
                  <h3 id="late-info-title" className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                    Project Info Terlambat
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {lateInfoDescription}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLateInfoTarget(null)}
                className="rounded-md p-1 transition-colors hover:bg-white/10"
                style={{ color: "var(--text-muted)" }}
                aria-label="Tutup"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-lg p-3" style={{ background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
              <div className="flex justify-between gap-4 text-xs">
                <span style={{ color: "var(--text-muted)" }}>No Project</span>
                <span className="font-mono font-semibold text-right" style={{ color: "var(--text-primary)" }}>{lateInfoTarget.auftragNr}</span>
              </div>
              <div className="flex justify-between gap-4 text-xs">
                <span style={{ color: "var(--text-muted)" }}>Nama Project</span>
                <span className="text-right font-medium" style={{ color: "var(--text-primary)" }}>{lateInfoTarget.projektname || "-"}</span>
              </div>
              <div className="flex justify-between gap-4 text-xs">
                <span style={{ color: "var(--text-muted)" }}>Koordinator</span>
                <span className="text-right" style={{ color: "var(--text-primary)" }}>{koordOf(lateInfoTarget) || "-"}</span>
              </div>
              <div className="flex justify-between gap-4 text-xs">
                <span style={{ color: "var(--text-muted)" }}>To Bali</span>
                <span className={`font-mono font-semibold ${lateInfoDateClass}`}>{fmtDate(lateInfoTarget.datenToAsia)}</span>
              </div>
              <div className="flex justify-between gap-4 text-xs">
                <span style={{ color: "var(--text-muted)" }}>Status</span>
                <span className={`font-semibold ${lateInfoDateClass}`}>{lateInfoStatus}</span>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setLateInfoTarget(null)}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors ${lateInfoButtonClass}`}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      <ExtractModal
        open={extractOpen}
        onClose={() => setExtractOpen(false)}
        // docType default ikut sheet aktif: tab AUFTRAG → "auftrag", tab lain
        // (Project Info/Ready/On Process/Nilai Staff/Selesai) → "project_info"
        // supaya hasil extract masuk ke status yang sesuai, bukan selalu Auftrag.
        defaultDocType={activeTab === "AUFTRAG" ? "auftrag" : "project_info"}
        onSaved={async () => {
          // Refresh data — modal yang putuskan kapan menutup (kalau ada
          // peringatan/skipped, modal tetap terbuka menampilkan laporan).
          // Notifikasi "Extract selesai" dihapus — laporan detail (baru/ditimpa/
          // skip) sudah ditampilkan di dalam modal extract.
          await refetchAuftraege();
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
function SearchIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
    </svg>
  );
}
function PlusIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
    </svg>
  );
}
function DownloadIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
    </svg>
  );
}
function DotsIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}
function ChevronDownIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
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
