"use client";

/**
 * Unified Extract PDF modal — port konsep webapp ExtractPDFModal ke staff_plan.
 *
 * Flow:
 *   • 1 tombol "Extract PDF" → modal ini
 *   • Drop / pilih BANYAK file PDF sekaligus
 *   • Tiap file: auto-parse via /api/auftraege/extract-pdf, lalu user pilih
 *     docType (Auftrag / Project Info) per file + edit field penting
 *   • Bulk save: tiap file di-route sesuai docType ke POST /api/auftraege
 *     (upsert:true → timpa kalau auftragNr sudah ada, preserve user edits;
 *     inheritance koordinator/warna + auto-archive ditangani server)
 *
 * Catatan: PI di-save dengan status PROJECT_INFO → server auto-archive Auftrag
 * induk (projektNo sama) + inherit warna/koordinator. Konsisten dengan model
 * staff_plan (1 row per auftragNr, status = stage workflow).
 */

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { format } from "date-fns";
import ComboboxInput from "./ComboboxInput";
import MultiStaffPicker from "./MultiStaffPicker";
import { SPECIALIST_OPTIONS } from "@/lib/specialistOptions";
import { pickUniqueColor, PROJECT_COLOR_PALETTE } from "@/lib/colors";
import { AUFTRAG_COLUMNS, PROJECT_INFO_COLUMNS, type Col } from "@/lib/auftragColumns";
import { isProjectVideoIdentity, isSameProjectName } from "@/lib/auftragFormat";
import ConfirmDialog from "@/components/ConfirmDialog";

type Extracted = Record<string, unknown>;

type Entry = {
  id: string;
  file: File;
  docType: "auftrag" | "project_info";
  state: "parsing" | "done" | "error";
  data?: Extracted;
  error?: string;
  /** Warna baris yang dialokasikan untuk file ini. */
  rowColor?: string;
  /** Kalau warna di-inherit dari project dengan projektNo sama, simpan asalnya. */
  colorInheritedFrom?: string;
  /** Kalau koordinator di-inherit dari Auftrag matching, simpan info source-nya. */
  koordinatorInheritedFrom?: { projektNo: string; status: string; docType: string };
};

/** Info project existing di DB dengan projectNo/auftragNr sama — dipakai untuk
 *  badge "AKAN DITIMPA" (duplikat real) + lookup koord & warna inheritance. */
type DuplicateInfo = {
  auftragNr: string;
  docType: string;
  status: string;
  projektname: string;
  coordinator: string;
  projektNo: string;
  rowColor: string | null;
};

type ProjectInfoUpdateTarget = {
  auftragNr: string;
  projektname: string;
  extractedCount: number;
};

type FieldDef = { key: string; label: string; type: "text" | "number" | "date" | "combobox" | "boolean" | "readonly"; options?: readonly string[] };


// Helper status auftrag - tidak ditimpa
const PROTECTED_AUFTRAG_STATUSES = new Set([
  "PROJECT_INFO",
  "READY",
  "ON_PROCESS",
  "NILAI_STAFF",
  "SELESAI",
]);

function isProtectedExistingAuftrag(
  docType: "auftrag" | "project_info",
  dup?: DuplicateInfo,
): boolean {
  // Hanya berlaku saat user upload sebagai Auftrag.
  // Kalau Auftrag dengan nomor yang sama sudah berada di proses lanjutan,
  // file ini hanya menjadi informasi, tidak boleh menimpa data existing.
  return (
    docType === "auftrag" &&
    !!dup &&
    PROTECTED_AUFTRAG_STATUSES.has(dup.status)
  );
}

function buildProjectInfoUpdateMessage(targets: ProjectInfoUpdateTarget[]): string {
  const totalProjects = targets.reduce((sum, target) => sum + target.extractedCount, 0);
  const lines = targets
    .map((target) => {
      const countText = target.extractedCount > 1
        ? ` (${target.extractedCount} file dengan nomor sama)`
        : "";
      return `- ${target.auftragNr} — ${target.projektname || "Nama Project"}${countText}`;
    })
    .join("\n");

  if (totalProjects === 1) {
    return `Data Project Info yang akan disimpan memiliki nomor yang sudah ada di Auftrag.\n\n${lines}\n\nJika dilanjutkan, data Auftrag tersebut akan diperbarui dan statusnya akan masuk ke proses Project Info.\n\nLanjutkan update data ini?`;
  }

  const uniqueText = targets.length === totalProjects
    ? ""
    : `\nNomor unik yang terkena update: ${targets.length}.`;

  return `Ada ${totalProjects} Project Info yang nomornya sudah ada di Auftrag.${uniqueText}\n\n${lines}\n\nJika dilanjutkan, semua data tersebut akan diperbarui dan masuk ke proses Project Info.`;
}


/**
 * Derive field preview extract LANGSUNG dari config kolom tabel
 * (AUFTRAG_COLUMNS / PROJECT_INFO_COLUMNS) — sama persis dengan webapp
 * ExtractPDFModal. Tujuan: jumlah & isi form SELALU match dengan kolom tabel
 * docType yang dipilih. Sebelumnya hardcoded CORE+SPEC yang tidak sinkron
 * dengan tabel Project Info (kurang overtime/overdate/hotlink/ket).
 *
 * Mapping Col.type → FieldDef.type. Kolom specialist (punya entry di
 * SPECIALIST_OPTIONS) jadi combobox dengan preset. Label = sub-header kolom,
 * atau nama group untuk single-col group.
 */
function fieldsFromColumns(cols: Col[]): FieldDef[] {
  return cols.map((c) => {
    const key = String(c.key);
    const label = c.label || c.group || key;
    if (key === "selisihMulai") return { key, label, type: "readonly" };
    const specOpts = SPECIALIST_OPTIONS[key];
    if (specOpts) return { key, label, type: "combobox", options: specOpts };
    const type: FieldDef["type"] =
      c.type === "date" ? "date" :
      c.type === "number" ? "number" :
      c.type === "boolean" ? "boolean" :
      "text";
    return { key, label, type };
  });
}

const AUFTRAG_FIELDS = fieldsFromColumns(AUFTRAG_COLUMNS);
const PROJECT_INFO_FIELDS = fieldsFromColumns(PROJECT_INFO_COLUMNS);

function dateFromValue(v: unknown): Date | null {
  const raw = typeof v === "string" ? v.trim() : "";
  if (!raw) return null;

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const dmy = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) return d;
    return null;
  }

  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toInputDate(v: unknown): string {
  if (!v || typeof v !== "string") return "";
  const d = dateFromValue(v);
  return d ? format(d, "dd.MM.yyyy") : v;
}

function toPickerDate(v: unknown): string {
  const d = dateFromValue(v);
  return d ? format(d, "yyyy-MM-dd") : "";
}

function dateTextToValue(v: string): string | null {
  if (!v.trim()) return "";
  const d = dateFromValue(v);
  return d ? d.toISOString() : null;
}

function selisihMulaiFromData(d: Record<string, unknown>): string {
  const toBali = dateFromValue(d.datenToAsia);
  const start = dateFromValue(d.tanggalMulai);
  if (!toBali || !start) return "";
  toBali.setHours(0, 0, 0, 0);
  start.setHours(0, 0, 0, 0);
  return String(Math.round((start.getTime() - toBali.getTime()) / 86400000));
}

function DateTextInput({
  value,
  onChange,
  className,
  style,
}: {
  value: unknown;
  onChange: (v: string | null) => void;
  className: string;
  style?: React.CSSProperties;
}) {
  const pickerRef = useRef<HTMLInputElement>(null);

  function openPicker() {
    const picker = pickerRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!picker) return;
    if (picker.showPicker) picker.showPicker();
    else picker.click();
  }

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        placeholder="dd.mm.yyyy"
        value={toInputDate(value)}
        onChange={(ev) => {
          const parsed = dateTextToValue(ev.target.value);
          onChange(parsed === null ? ev.target.value : parsed);
        }}
        className={`${className} pr-8`}
        style={style}
      />
      <input
        ref={pickerRef}
        type="date"
        value={toPickerDate(value)}
        onChange={(ev) => onChange(ev.target.value ? new Date(ev.target.value).toISOString() : "")}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute h-px w-px opacity-0"
      />
      <button
        type="button"
        onClick={openPicker}
        title="Pilih tanggal"
        className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100"
        style={{ color: "var(--input-text)" }}
      >
        <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
        </svg>
      </button>
    </div>
  );
}

type SkippedItem = { filename: string; auftragNr: string; reason: string };
type SaveSummary = {
  created: number;
  updated: number;
  deleted: number;
  failed: number;
  skipped: SkippedItem[];
  warnings: string[];
};

export default function ExtractModal({
  open, onClose, onSaved, defaultDocType = "auftrag",
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (summary: SaveSummary) => void;
  /** docType default untuk file baru — ikut sheet yang sedang aktif. Saat user
   *  extract dari tab Project Info/Ready/dst., default ke "project_info" supaya
   *  hasil simpan masuk ke PROJECT_INFO, bukan AUFTRAG. Port webapp. */
  defaultDocType?: "auftrag" | "project_info";
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Entry id yang sudah di-auto-expand/collapse sekali — supaya toggle manual
  // user tidak ditimpa oleh efek auto-default.
  const autoHandledRef = useRef<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  // ── State alokasi warna lintas-batch (port webapp ExtractPDFModal) ─────────
  // Warna hex (uppercase) yang sudah dipakai project lain di DB + warna yang
  // sudah dialokasikan ke entry lain dalam batch ini. Pickup `pickUniqueColor`
  // pakai set ini supaya generated color benar-benar unik.
  const usedColorsRef = useRef<Set<string>>(new Set());
  // projektNo → rowColor — supaya 2 file di batch yang sama dengan projektNo
  // sama otomatis dapat warna yang sama (warna = identitas project lintas-doc).
  const projectColorMapRef = useRef<Map<string, string>>(new Map());

  // Daftar project existing di DB: auftragNr → info. Dipakai untuk:
  //   - Badge "⚠ AKAN DITIMPA" (real duplikat: auftragNr+docType sama)
  //   - Inherit koordinator otomatis saat PI baru disimpan untuk projektNo
  //     yang sudah punya Auftrag berkoordinator.
  const [existingByNr, setExistingByNr] = useState<Map<string, DuplicateInfo[]>>(new Map());
  // projektNo → DuplicateInfo (pertama yang ditemukan dengan koord valid) —
  // untuk inherit koord saat parsing PI baru.
  const [existingByprojektNo, setExistingByprojektNo] = useState<Map<string, DuplicateInfo>>(new Map());

  // ── Pre-fetch: warna terpakai + daftar Auftrag existing untuk duplicate
  //    detection + inheritance. cache:"no-store" supaya tidak menampilkan
  //    "AKAN DITIMPA" / inherit data yang sudah basi.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/auftraege", { cache: "no-store" });
        if (!r.ok || cancelled) return;
        const arr = (await r.json()) as Array<{
          auftragNr: string; docType: string; status: string;
          projektname: string; coordinator: string; projektNo: string; rowColor: string | null;
        }>;
        if (cancelled) return;
        const used = new Set<string>();
        const byNr = new Map<string, DuplicateInfo[]>();
        const byPid = new Map<string, DuplicateInfo>();
        for (const a of arr) {
          if (a.rowColor) used.add(a.rowColor.toUpperCase());
          const info: DuplicateInfo = {
            auftragNr: a.auftragNr ?? "",
            docType: a.docType ?? "auftrag",
            status: a.status,
            projektname: a.projektname ?? "",
            coordinator: a.coordinator ?? "",
            projektNo: a.projektNo ?? "",
            rowColor: a.rowColor,
          };
          if (a.auftragNr) {
            const list = byNr.get(a.auftragNr) ?? [];
            list.push(info);
            byNr.set(a.auftragNr, list);
          }
          if (a.projektNo) {
            const prev = byPid.get(a.projektNo);
            const prevHasKoord = !!(prev?.coordinator && prev.coordinator !== "");
            const curHasKoord = !!(info.coordinator && info.coordinator !== "");
            if (!prev || (curHasKoord && !prevHasKoord)) byPid.set(a.projektNo, info);
          }
        }
        // MERGE (bukan timpa): kalau ada file yang sudah dialokasikan warna
        // SEBELUM fetch ini selesai (race saat batch besar / fetch lambat),
        // warnanya tetap dipertahankan di set → tetap dihindari alokasi
        // berikutnya → warna project TIDAK pernah kembar. Menimpa akan
        // "melupakan" warna batch tadi sehingga bisa dipakai ulang.
        for (const c of used) usedColorsRef.current.add(c);
        setExistingByNr(byNr);
        setExistingByprojektNo(byPid);
      } catch { /* biarkan kosong */ }
    })();
    return () => { cancelled = true; };
  }, [open]);

  // Alokasi 1 warna unik baru — tandai dipakai supaya pemanggil berikutnya
  // tidak dapat warna sama.
  const allocateColor = useCallback((): string => {
    const c = pickUniqueColor(usedColorsRef.current);
    usedColorsRef.current.add(c.toUpperCase());
    return c;
  }, []);

  const releaseColor = useCallback((c: string | null | undefined): void => {
    if (c) usedColorsRef.current.delete(c.toUpperCase());
  }, []);

  /**
   * Tentukan rowColor untuk parsed PDF:
   *   1. Kalau projektNo sudah ada di DB ATAU sudah dialokasikan untuk sibling
   *      di batch yang sama → inherit warnanya (identitas project konsisten).
   *   2. Kalau tidak ada match → allocate warna unik baru + catat ke map.
   *
   * Return { color, inheritedFrom } — inheritedFrom dipakai untuk badge UI.
   */
  const resolveColor = useCallback((projektNo: string): { color: string; inheritedFrom?: string } => {
    const key = (projektNo ?? "").trim();
    if (key) {
      // 1) Sibling sebatch dengan projektNo sama.
      const fromBatch = projectColorMapRef.current.get(key);
      if (fromBatch) return { color: fromBatch, inheritedFrom: key };
      // 2) Project existing di DB dengan projektNo sama (warna existing).
      const fromDb = existingByprojektNo.get(key);
      if (fromDb?.rowColor) {
        projectColorMapRef.current.set(key, fromDb.rowColor);
        return { color: fromDb.rowColor, inheritedFrom: key };
      }
    }
    // 3) Allocate warna unik baru + catat ke map batch.
    const color = allocateColor();
    if (key) projectColorMapRef.current.set(key, color);
    return { color };
  }, [allocateColor, existingByprojektNo]);
  // Laporan hasil simpan terakhir — ditampilkan di modal sampai user tutup
  // (kalau ada warnings/skipped/error, modal sengaja TIDAK auto-close).
  const [savedReport, setSavedReport] = useState<{
    created: number; updated: number; deleted: number;
    warnings: string[]; skipped: SkippedItem[]; error?: string;
  } | null>(null);
  const [projectInfoUpdateConfirm, setProjectInfoUpdateConfirm] = useState<ProjectInfoUpdateTarget[] | null>(null);
  // Color picker popover yang sedang terbuka (per-entry id).
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);
  // Entry id yang sedang "Lookup" koordinator (untuk spinner pada tombol).
  const [lookupBusyId, setLookupBusyId] = useState<string | null>(null);

  const parseFile = useCallback(async (entry: Entry) => {
    try {
      const fd = new FormData();
      fd.append("file", entry.file);
      const res = await fetch("/api/auftraege/extract-pdf", { method: "POST", body: fd });
      if (!res.ok) {
        let msg = "Extract gagal";
        try { const p = await res.json(); msg = p.error || msg; } catch { /**/ }
        throw new Error(msg);
      }

      const { extracted } = await res.json();
      const cleaned = Object.fromEntries(
        Object.entries(extracted as Extracted).filter(([k]) => !k.startsWith("_")),
      );
      cleaned.selisihMulai = selisihMulaiFromData(cleaned);

      const isVideoExtract =
        String(cleaned.format ?? "").trim().toLowerCase() === "video" ||
        cleaned.video === true ||
        cleaned.rowColor === "red";

      const parserColor =
        typeof cleaned.rowColor === "string" && cleaned.rowColor.trim()
          ? cleaned.rowColor
          : null;

      // Resolve warna baris untuk file ini. Kalau projektNo di-parse → coba
      // inherit dari sibling sebatch / project DB; kalau tidak → allocate unik.
      // Khusus Format Video: preview langsung merah, jangan pakai warna auto/inherit.
      const projektNo = String(cleaned.projektNo ?? "");
      const resolved = resolveColor(projektNo);

      const color = isVideoExtract
        ? "#ef4444"
        : parserColor || resolved.color;

      const inheritedFrom = isVideoExtract
        ? undefined
        : resolved.inheritedFrom;

      if (isVideoExtract) {
        cleaned.rowColor = "red";
      }    

      // Inheritance koord: kalau file ini PI (default docType auftrag, tapi user
      // bisa toggle) dan ada Auftrag DB dengan projektNo sama yang berkoord,
      // simpan info source-nya untuk badge. Pewarisan nilai sebenarnya juga di
      // server (bulk route), tapi badge UI memberi tahu user up-front.
      let koordinatorInheritedFrom: Entry["koordinatorInheritedFrom"];
      const dbSibling = projektNo ? existingByprojektNo.get(projektNo) : undefined;
      if (dbSibling && dbSibling.coordinator && dbSibling.coordinator !== "") {
        if (!cleaned.coordinator || cleaned.coordinator === "" || cleaned.coordinator === "-") {
          cleaned.coordinator = dbSibling.coordinator;
          koordinatorInheritedFrom = {
            projektNo,
            status: dbSibling.status,
            docType: dbSibling.docType,
          };
        }
      }

      setEntries((prev) =>
        prev.map((e) =>
          e.id === entry.id
            ? { ...e, state: "done", data: cleaned, rowColor: color, colorInheritedFrom: inheritedFrom, koordinatorInheritedFrom }
            : e,
        ),

      );
    } catch (err) {
      setEntries((prev) => prev.map((e) => e.id === entry.id ? { ...e, state: "error", error: (err as Error).message } : e));
    }
  }, [resolveColor, existingByprojektNo]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const pdfs = Array.from(files).filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) return;
    const newEntries: Entry[] = pdfs.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      docType: defaultDocType, // ikut sheet aktif (Project Info → project_info)
      state: "parsing",
    }));
    setEntries((prev) => [...prev, ...newEntries]);
    for (const e of newEntries) void parseFile(e);
  }, [parseFile, defaultDocType]);

  function updateField(id: string, key: string, value: unknown) {
    setEntries((prev) => prev.map((e) => {
      if (e.id !== id) return e;
      const data = { ...e.data, [key]: value };
      if (key === "datenToAsia" || key === "tanggalMulai") {
        data.selisihMulai = selisihMulaiFromData(data);
      }
      return { ...e, data };
    }));
  }
  function setDocType(id: string, docType: Entry["docType"]) {
    setEntries((prev) => prev.map((e) => e.id === id ? { ...e, docType } : e));
  }
  function removeEntry(id: string) {
    setEntries((prev) => {
      const target = prev.find((e) => e.id === id);
      // Lepas warna supaya bisa di-reuse oleh allocate berikutnya.
      releaseColor(target?.rowColor ?? null);
      return prev.filter((e) => e.id !== id);
    });
  }

  /** Ubah warna baris untuk entry tertentu (dari ColorPickerPopover). */
  function changeColor(id: string, newColor: string) {
    setEntries((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        releaseColor(e.rowColor);
        usedColorsRef.current.add(newColor.toUpperCase());
        // Sinkronkan ke batch map juga (kalau punya projektNo).
        const pid = String(e.data?.projektNo ?? "").trim();
        if (pid) projectColorMapRef.current.set(pid, newColor);
        return { ...e, rowColor: newColor, colorInheritedFrom: undefined };
      }),
    );
  }

  /** Acak ulang warna unik untuk entry — sambil tetap menghindari warna lain. */
  function regenerateColor(id: string) {
    setEntries((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        releaseColor(e.rowColor);
        const next = pickUniqueColor(usedColorsRef.current);
        usedColorsRef.current.add(next.toUpperCase());
        const pid = String(e.data?.projektNo ?? "").trim();
        if (pid) projectColorMapRef.current.set(pid, next);
        return { ...e, rowColor: next, colorInheritedFrom: undefined };
      }),
    );
  }
  function toggleExpand(id: string) {
    autoHandledRef.current.add(id); // user override → jangan auto-atur lagi
    setExpanded((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  // Auto-expand/collapse default (port webapp): saat sebuah entry selesai parse
  // dan status duplikat-nya sudah diketahui, entry NON-duplikat di-EXPAND
  // (tampilkan field) dan entry duplikat-real di-COLLAPSE (tampilkan notice
  // peringatan). Hanya sekali per entry — toggle manual user setelahnya tetap
  // dihormati (lihat autoHandledRef di toggleExpand).
  useEffect(() => {
    let changed = false;
    const nextExpanded = new Set(expanded);
    for (const e of entries) {
      if (e.state !== "done" || !e.data) continue;
      if (autoHandledRef.current.has(e.id)) continue;
      const dupInfo = findDuplicateInfo(e);
      const isRealDup = !!dupInfo && dupInfo.docType === e.docType;
      autoHandledRef.current.add(e.id);
      if (isRealDup) { if (nextExpanded.delete(e.id)) changed = true; }
      else if (!nextExpanded.has(e.id)) { nextExpanded.add(e.id); changed = true; }
    }
    if (changed) setExpanded(nextExpanded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, existingByNr]);

  function handleClose() {
    if (saving) return;
    setProjectInfoUpdateConfirm(null);
    setSavedReport(null);
    setEntries([]);
    setExpanded(new Set());
    autoHandledRef.current.clear();
    // Reset state alokasi warna → sesi berikutnya mulai bersih dari DB
    // (di-fetch ulang saat open). Cegah ref tumbuh tak terbatas antar sesi.
    usedColorsRef.current.clear();
    projectColorMapRef.current.clear();
    onClose();
  }

  // const doneEntries = entries.filter((e) => e.state === "done" && e.data);
  function shouldSkipSave(e: Entry): boolean {
    if (e.state !== "done" || !e.data) return true;

    const dup = findDuplicateInfo(e);

    return isProtectedExistingAuftrag(e.docType, dup);
  }

  function findDuplicateInfo(e: Entry): DuplicateInfo | undefined {
    if (e.state !== "done" || !e.data) return undefined;
    const nr = String(e.data.auftragNr ?? "");
    if (!nr || nr === "-") return undefined;

    const candidates = existingByNr.get(nr) ?? [];
    if (isProjectVideoIdentity(e.docType, String(e.data.format ?? ""), Boolean(e.data.video))) {
      const projectName = String(e.data.projektname ?? "");
      return candidates.find((dup) => isSameProjectName(dup.projektname, projectName));
    }

    return candidates.find((dup) => dup.docType === e.docType) ?? candidates[0];
  }

  function findProjectInfoUpdateTarget(e: Entry): ProjectInfoUpdateTarget | null {
    if (e.state !== "done" || !e.data || e.docType !== "project_info") return null;

    const nr = String(e.data.auftragNr ?? "").trim();
    if (nr && nr !== "-") {
      const candidates = existingByNr.get(nr) ?? [];
      const existingProjectInfo = candidates.find((dup) => dup.docType === "project_info");
      if (!existingProjectInfo) {
        const auftrag = candidates.find((dup) => dup.docType === "auftrag" && dup.status === "AUFTRAG");
        if (auftrag) {
          return {
            auftragNr: auftrag.auftragNr || nr,
            projektname: auftrag.projektname || String(e.data.projektname ?? ""),
            extractedCount: 1,
          };
        }
      }
    }

    const projektNo = String(e.data.projektNo ?? "").trim();
    const sibling = projektNo ? existingByprojektNo.get(projektNo) : undefined;
    if (sibling?.docType === "auftrag" && sibling.status === "AUFTRAG") {
      return {
        auftragNr: sibling.auftragNr || nr || projektNo,
        projektname: sibling.projektname || String(e.data.projektname ?? ""),
        extractedCount: 1,
      };
    }

    return null;
  }

  function projectInfoUpdateTargets(): ProjectInfoUpdateTarget[] {
    const byNr = new Map<string, ProjectInfoUpdateTarget>();
    for (const e of doneEntries) {
      const target = findProjectInfoUpdateTarget(e);
      if (!target) continue;
      const existing = byNr.get(target.auftragNr);
      if (existing) {
        byNr.set(target.auftragNr, {
          ...existing,
          projektname: existing.projektname || target.projektname,
          extractedCount: existing.extractedCount + 1,
        });
      } else {
        byNr.set(target.auftragNr, target);
      }
    }
    return [...byNr.values()];
  }

  const doneEntries = entries.filter(
    (e) => e.state === "done" && e.data && !shouldSkipSave(e)
  );

  const protectedEntries = entries.filter(
    (e) => e.state === "done" && e.data && shouldSkipSave(e)
  );

  const parsingCount = entries.filter((e) => e.state === "parsing").length;

  /** Set warna terpakai (DB + entry lain) yang harus di-disable di picker entry
   *  tertentu — minus warna milik entry ini sendiri supaya tetap aktif sebagai
   *  pilihan saat ini. */
  function disabledColorsFor(entryId: string): Set<string> {
    const out = new Set(usedColorsRef.current);
    const me = entries.find((e) => e.id === entryId)?.rowColor?.toUpperCase();
    if (me) out.delete(me);
    return out;
  }

  /** Lookup koordinator by hours via /api/coordinator → set ke field. */
  async function handleLookupKoord(entryId: string) {
    const e = entries.find((x) => x.id === entryId);
    if (!e?.data) return;
    const hoursRaw = e.data.hoursTotal;
    const hours = typeof hoursRaw === "number" ? hoursRaw : Number(hoursRaw) || 0;
    setLookupBusyId(entryId);
    try {
      const res = await fetch("/api/coordinator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours }),
      });
      if (res.ok) {
        const j = await res.json();
        if (typeof j.coordinator === "string") {
          updateField(entryId, "coordinator", j.coordinator);
        }
      }
    } catch { /* ignore */ }
    finally { setLookupBusyId(null); }
  }

  /** Apakah field di entry ini ditandai low-confidence oleh parser. */
  function isLowConfidence(data: Extracted | undefined, key: string): boolean {
    const conf = (data as Record<string, unknown>)?.confidence as Record<string, string> | undefined;
    return conf?.[key] === "low";
  }

  async function saveAll(confirmedProjectInfoUpdate = false) {
    if (!doneEntries.length) return;
    if (!confirmedProjectInfoUpdate) {
      const targets = projectInfoUpdateTargets();
      if (targets.length > 0) {
        setProjectInfoUpdateConfirm(targets);
        return;
      }
    }

    setProjectInfoUpdateConfirm(null);
    setSaving(true);
    setSavedReport(null);

    // Susun items untuk endpoint bulk — port pola webapp /api/projects/bulk.
    // Sertakan rowColor yang sudah dialokasikan / di-pick user supaya warna
    // baris konsisten dengan UI extract.
    const items = doneEntries.map((e) => {
      const d = e.data!;
      const persistedData = Object.fromEntries(
        Object.entries(d).filter(([key]) => key !== "selisihMulai"),
      );
      const status = e.docType === "project_info" ? "PROJECT_INFO" : "AUFTRAG";
      return {
        filename: e.file.name,
        data: {
          ...persistedData,
          docType: e.docType,
          status,
          // Biarkan auftragNr kosong kalau memang gagal di-parse — server akan
          // tolak (skipped) dengan alasan jelas, BUKAN auto-isi sembarang ID.
          auftragNr: (d.auftragNr as string) || "",
          rowColor: e.rowColor ?? null,
        },
      };
    });

    type BulkResp = {
      ok: boolean;
      error?: string;
      created?: number;
      updated?: number;
      deleted?: number;
      skipped?: SkippedItem[];
      warnings?: string[];
      savedRows?: { id: string; auftragNr: string; filename?: string; kind: "create" | "update" }[];
    };

    let resp: BulkResp = { ok: false };
    let httpOk = false;
    try {
      const r = await fetch("/api/auftraege/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      httpOk = r.ok;
      resp = (await r.json()) as BulkResp;
    } catch (err) {
      resp = { ok: false, error: (err as Error).message };
    }

    const created = resp.created ?? 0;
    const updated = resp.updated ?? 0;
    const deleted = resp.deleted ?? 0;
    const skipped = resp.skipped ?? [];
    const warnings = resp.warnings ?? [];

    // PDF storage best-effort, hanya untuk baris yang berhasil disimpan.
    // Map by auftragNr → entry file. Failed di sini tidak dihitung sebagai
    // gagal-simpan-data (data sudah aman; PDF hanyalah lampiran).
    if (resp.ok && resp.savedRows) {
      const byFilename = new Map<string, File>();
      const byNr = new Map<string, File>();
      for (const e of doneEntries) {
        const nr = (e.data?.auftragNr as string) || "";
        byFilename.set(e.file.name, e.file);
        if (nr) byNr.set(nr, e.file);
      }
      for (const row of resp.savedRows) {
        const file = (row.filename ? byFilename.get(row.filename) : undefined) ?? byNr.get(row.auftragNr);
        if (!file) continue;
        try {
          const pfd = new FormData(); pfd.append("file", file);
          await fetch(`/api/auftraege/${row.id}/store-auftrag-pdf`, { method: "POST", body: pfd });
        } catch { /* ignore */ }
      }
    }

    setSaving(false);

    // ── Post-save: PERSIS webapp ExtractPDFModal ──────────────────────────────
    // Gagal NYATA (HTTP error / ok:false, mis. DB error) → tampilkan error,
    // JANGAN clear entries supaya user bisa coba simpan lagi tanpa upload ulang.
    const failedRequest = !httpOk || resp.ok === false;
    if (failedRequest) {
      setSavedReport({ created, updated, deleted, warnings, skipped, error: resp.error ?? "Gagal menyimpan." });
      return;
    }

    // SUKSES (request ok) → SELALU bersihkan entries, walau ada warning/skip.
    // Warning/skip itu hanya laporan informatif; data yang valid sudah tersimpan.
    // Ini yang bikin warning TIDAK "sticky": entry duplikat tak tertinggal di
    // modal, jadi save berikutnya tak mengulang warning yang sama.
    setEntries([]);
    setExpanded(new Set());

    const failed = skipped.length;
    onSaved({ created, updated, deleted, failed, skipped, warnings });

    if (warnings.length === 0 && skipped.length === 0) {
      // Bersih total → tutup modal otomatis setelah jeda singkat.
      setTimeout(() => { handleClose(); }, 800);
    } else {
      // Ada warning/skip → biarkan modal terbuka menampilkan laporan
      // (tapi entries SUDAH kosong, jadi tak bisa ke-save ulang & re-warning).
      setSavedReport({ created, updated, deleted, warnings, skipped });
    }
  }

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50" onClick={handleClose} />
      <div className="fixed left-1/2 top-[8vh] z-50 w-full max-w-3xl -translate-x-1/2 px-4" role="dialog" aria-label="Extract PDF">
        <div className="rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[84vh]" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3 border-b shrink-0" style={{ borderColor: "var(--border)" }}>
            <div>
              <h2 className="text-sm font-semibold">Extract PDF</h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>Upload banyak PDF — pilih tipe (Auftrag / Project Info) per file</p>
            </div>
            <button onClick={handleClose}
              title="Tutup"
              className="shrink-0 flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-[var(--nav-hover-bg)]"
              style={{ color: "var(--text-muted)" }}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Body */}
          <div className="overflow-y-auto px-5 py-4 space-y-3">
            {/* Dropzone */}
            <div
              onDragOver={(e: DragEvent) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e: DragEvent) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
              onClick={() => fileRef.current?.click()}
              className={`cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition-colors ${dragOver ? "border-blue-500 bg-blue-500/5" : "border-[var(--border)]"}`}
            >
              <svg className="mx-auto h-8 w-8 opacity-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 8.25H7.5a2.25 2.25 0 00-2.25 2.25v9a2.25 2.25 0 002.25 2.25h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25H15M9 12l3 3m0 0l3-3m-3 3V2.25" />
              </svg>
              <div className="text-sm mt-1">Tarik & lepas PDF di sini, atau klik untuk pilih</div>
              <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>Bisa banyak file sekaligus</div>
              <input ref={fileRef} type="file" accept=".pdf" multiple className="hidden"
                onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); if (fileRef.current) fileRef.current.value = ""; }} />
            </div>

            {/* File cards */}
            {entries.map((e) => {
              const isExpanded = expanded.has(e.id);
              const d = e.data || {};
              // Duplikat real: auftragNr existing dengan docType SAMA. Cross-docType
              // (PI baru vs Auftrag existing) bukan duplikat — itu workflow normal
              // (auto-delete di server). Webapp-pattern.

              const nr = String(d.auftragNr ?? "");
              const dup = findDuplicateInfo(e);

              // Data existing yang sudah masuk proses lanjutan tidak boleh ditimpa.
              const isProtectedExisting = isProtectedExistingAuftrag(e.docType, dup);

              // Duplikat real: auftragNr existing dengan docType yang sama.
              const isRealDuplicate = !!dup && dup.docType === e.docType;

              // Info-only:
              // Jika user upload sebagai Auftrag, tetapi nomor ini sudah ada di PROJECT_INFO / READY / dst,
              // maka card hanya menampilkan informasi, tidak boleh dibuka form detail.
              const isInfoOnly = e.state === "done" && isProtectedExisting;
              const canExpand = e.state === "done" && !isInfoOnly;

              return (
                <div key={e.id} className="rounded-lg border overflow-hidden"
                  // style={{ borderColor: isRealDuplicate && e.state === "done" ? "rgb(252 211 77 / 0.6)" : "var(--border)" }}
                  style={{
                    borderColor:
                      e.state === "done" && (isRealDuplicate || isProtectedExisting)
                        ? "rgb(252 211 77 / 0.6)"
                        : "var(--border)",
                  }}
                >
                  {/* Header card — klik di mana saja (saat done) untuk expand/
                      collapse, seperti webapp. Anak interaktif (swatch, select,
                      ✕) pakai stopPropagation supaya tidak ikut toggle.
                      Bg per-state (webapp): done→emerald, error→red, lain→card. */}
                  <div
                    className={`flex items-center gap-2 px-3 py-2 ${
                    e.state === "done" && (isRealDuplicate || isProtectedExisting)
                      ? `${canExpand ? "cursor-pointer" : "cursor-default"} select-none bg-amber-50 dark:bg-amber-900/20`
                      : e.state === "done"  ? "cursor-pointer select-none bg-emerald-50 dark:bg-emerald-900/20"
                      : e.state === "error" ? "bg-red-50 dark:bg-red-900/20"
                      : "bg-[var(--card)]"
                    }`}
                    onClick={() => {
                      if (canExpand) toggleExpand(e.id);
                    }}
                  >
                    {/* Color swatch (per-file) + popover picker — hanya saat done */}
                    {e.state === "done" && e.rowColor && (
                      <div className="relative shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(ev) => { ev.stopPropagation(); setPickerOpenId(pickerOpenId === e.id ? null : e.id); }}
                          title={
                            e.colorInheritedFrom
                              ? `Warna inherit dari project ${e.colorInheritedFrom} (${e.rowColor}). Klik untuk ganti.`
                              : `Klik untuk ganti warna (${e.rowColor})`
                          }
                          className="inline-block w-4 h-4 rounded-full border border-black/40 hover:ring-2 hover:ring-white/40 transition-shadow cursor-pointer"
                          style={{ backgroundColor: e.rowColor }}
                          aria-label="Ganti warna baris"
                        />
                        {e.colorInheritedFrom && (
                          <span
                            title={`Warna mengikuti project ${e.colorInheritedFrom} yang sudah ada`}
                            className="text-[10px] px-1 py-0.5 rounded bg-blue-600 text-white border border-blue-700 whitespace-nowrap font-medium"
                          >↪ warna</span>
                        )}
                        {pickerOpenId === e.id && (
                          <ColorPickerPopover
                            current={e.rowColor}
                            disabled={disabledColorsFor(e.id)}
                            onPick={(c) => changeColor(e.id, c)}
                            onRegenerate={() => regenerateColor(e.id)}
                            onClose={() => setPickerOpenId(null)}
                          />
                        )}
                      </div>
                    )}
                    <span className="text-xs font-mono truncate flex-1" title={e.file.name}>{e.file.name}</span>
                    {/* Badge "↪ koord" — koordinator di-inherit dari Auftrag existing */}
                    {e.state === "done" && e.koordinatorInheritedFrom && (
                      <span
                        title={`Koordinator mengikuti ${e.koordinatorInheritedFrom.docType.toUpperCase()} dengan projektNo ${e.koordinatorInheritedFrom.projektNo} (status ${e.koordinatorInheritedFrom.status})`}
                        className="text-[10px] px-1 py-0.5 rounded bg-emerald-600 text-white border border-emerald-700 whitespace-nowrap shrink-0 cursor-help font-medium"
                      >↪ koord</span>
                    )}

                    {/* Badge duplicate/protected */}
                    {e.state === "done" && dup && (isRealDuplicate || isProtectedExisting) && (
                      <span
                        title={
                          isProtectedExisting
                            ? `Auftrag "${nr}" sudah ada di status ${dup.status} (${dup.projektname}). File ini tidak akan disimpan agar data proses berjalan tidak tertimpa.`
                            : `Auftrag "${nr}" sudah ada di status ${dup.status} (${dup.projektname}). Save akan memperbarui data existing.`
                        }
                        className={[
                          "text-[10px] px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 cursor-help font-semibold",
                          isProtectedExisting
                            ? "bg-amber-500 text-white border-amber-600"
                            : "bg-orange-500 text-white border-orange-600",
                        ].join(" ")}
                      >
                        {isProtectedExisting ? "⚠ SUDAH ADA" : "⚠ AKAN UPDATE"}
                      </span>
                    )}

                    {e.state === "parsing" && <span className="text-[11px] text-blue-500">⚙ parsing…</span>}
                    {e.state === "error" && <span className="text-[11px] text-red-500" title={e.error}>✕ {e.error}</span>}
                    {e.state === "done" && (
                      <>
                        <select
                          value={e.docType}
                          onClick={(ev) => ev.stopPropagation()}
                          onChange={(ev) => setDocType(e.id, ev.target.value as Entry["docType"])}
                          className="text-xs rounded border px-1.5 py-0.5"
                          style={{
                            borderColor: "var(--border)",
                            background: "var(--input-bg)",
                            color: "var(--input-text)",
                          }}
                        >
                          <option value="auftrag">Auftrag</option>
                          <option value="project_info">Project Info</option>
                        </select>

                        {canExpand && (
                          <span
                            className="text-[11px]"
                            style={{ color: "var(--text-muted)" }}
                            aria-hidden
                          >
                            {isExpanded ? "▲" : "▼"}
                          </span>
                        )}
                      </>
                    )}

                    <button onClick={(ev) => { ev.stopPropagation(); removeEntry(e.id); }}
                      className="text-xs transition-colors"
                      style={{ color: "var(--text-muted)" }}
                      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = "var(--text-primary)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)"; }}
                    >✕</button>
                  </div>

                  {/* Summary line (collapsed) — bg menyambung header supaya area
                      atas card 1 warna. Duplikat → amber, normal → emerald. mereka */}
                  {e.state === "done" && (!isExpanded || isInfoOnly) && (
                    <div
                      className={`px-3 pb-2 text-[11px] flex flex-wrap gap-x-3 gap-y-0.5 ${
                        isRealDuplicate || isProtectedExisting
                          ? "bg-amber-50 dark:bg-amber-900/20"
                          : "bg-emerald-50 dark:bg-emerald-900/20"
                      }`}
                      style={{
                        color:
                          isRealDuplicate || isProtectedExisting
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                      }}
                    >
                      <span className="font-mono font-semibold">{String(d.auftragNr || d.projektNo || "—")}</span>
                      <span>{String(d.projektname || "— tanpa nama —")}</span>
                      {!!d.format && <span>· {String(d.format)}</span>}
                      {!!d.hoursTotal && <span>· {String(d.hoursTotal)}h</span>}
                    </div>
                  )}

                  {/* Notice duplikat — HANYA muncul saat collapsed + duplikat real
                      (auftragNr + docType sama). Port webapp ExtractPDFModal:
                      jelaskan save akan menimpa, user edits tetap utuh, klik header
                      untuk edit / ✕ untuk skip. */}


                  {e.state === "done" && dup && (isInfoOnly || (!isExpanded && isRealDuplicate)) && (
                      <div className="px-3 py-2.5 text-[11px] border-t bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-500/30 text-amber-950 dark:text-amber-200">
                        <div className="font-semibold mb-1 text-amber-800 dark:text-amber-300">
                        ⚠ Project {String(d.auftragNr)} sudah ada ({dup.status})
                      </div>

                      {isInfoOnly ? (
                        <div className="leading-relaxed text-amber-900 dark:text-amber-200/90">
                          Data Project ini sudah berada di proses <strong>{dup.status}</strong>, sehingga file ini
                          <strong> tidak akan disimpan</strong> agar tidak ada dua data yang bernomor sama.
                          Klik <strong>X/Tutup</strong> untuk menutup proses ini.
                        </div>
                      ) : (
                        <div className="leading-relaxed text-amber-900 dark:text-amber-200/90">
                          Data Project ini sudah ada dan masih bisa diperbarui dari hasil parsing terbaru.
                          Klik tombol edit untuk lihat / edit detail, atau ✕ untuk skip file ini.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Editable grid (expanded) */}
                  {e.state === "done" && isExpanded && !isInfoOnly && (
                    <div className="border-t pt-3" style={{ borderColor: "var(--border)" }}>
                  
                    <div className="px-3 pb-3 grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-2">
                      {(e.docType === "project_info" ? PROJECT_INFO_FIELDS : AUFTRAG_FIELDS).map((f) => {
                        const raw = d[f.key];
                        const lowConf = isLowConfidence(e.data, f.key);
                        const isKoord = f.key === "coordinator";
                        const colSpan = isKoord ? "col-span-2" : ""; // Koord field lebih lebar
                        return (
                          <div key={f.key} className={`flex flex-col gap-0.5 min-w-0 ${colSpan}`}>
                            <label className="text-[10px] uppercase tracking-wide flex items-center gap-1" style={{ color: "var(--text-muted)" }}>
                              {f.label}
                              {lowConf && (
                                <span
                                  title="Confidence rendah dari parser — periksa nilai ini"
                                  className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400"
                                  aria-label="Low confidence"
                                />
                              )}
                            </label>
                            {f.type === "readonly" ? (
                              <div
                                className="px-1.5 py-1 text-xs rounded border font-mono opacity-80"
                                style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--text-secondary)" }}
                              >
                                {raw === null || raw === undefined || raw === "" ? "-" : String(raw)}
                              </div>
                            ) : isKoord ? (
                              <div className="flex items-center gap-1">
                                <MultiStaffPicker
                                  value={typeof raw === "string" ? raw : (raw ? String(raw) : "")}
                                  onChange={(next) => updateField(e.id, "coordinator", next)}
                                  className="flex-1"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleLookupKoord(e.id)}
                                  disabled={lookupBusyId === e.id}
                                  title="Lookup koordinator berdasarkan hours (set sebagai pilihan awal)"
                                  className="shrink-0 px-2 py-1 rounded text-xs disabled:opacity-50 transition-colors"
                                  style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
                                  onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-subtle)"; }}
                                  onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
                                >
                                  {lookupBusyId === e.id ? "…" : "Lookup"}
                                </button>
                              </div>
                            ) : f.type === "date" ? (
                              <DateTextInput
                                value={raw}
                                onChange={(next) => updateField(e.id, f.key, next)}
                                className={`px-1.5 py-1 text-xs rounded border font-mono ${lowConf ? "border-amber-500/60 text-amber-700" : ""}`}
                                style={lowConf ? undefined : { borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" }}
                              />
                            ) : f.type === "number" ? (
                              <input type="number" value={typeof raw === "number" ? raw : (raw ? Number(raw) : 0)}
                                onChange={(ev) => updateField(e.id, f.key, Number(ev.target.value))}
                                className={`px-1.5 py-1 text-xs rounded border font-mono ${lowConf ? "border-amber-500/60 text-amber-700" : ""}`}
                                style={lowConf ? undefined : { borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" }} />
                            ) : f.type === "combobox" ? (
                              <ComboboxInput value={typeof raw === "string" ? raw : (raw ? String(raw) : "")}
                                options={f.options ?? []} onChange={(next) => updateField(e.id, f.key, next)}
                                placeholder="Pilih / ketik…" className="px-1.5 py-1 text-xs rounded border w-full"
                                historyKey={`specialist:${f.key}`}
                                style={{ borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" } as React.CSSProperties} />
                            ) : f.type === "boolean" ? (
                              <select
                                value={raw ? "1" : "0"}
                                onChange={(ev) => updateField(e.id, f.key, ev.target.value === "1")}
                                className="px-1.5 py-1 text-xs rounded border"
                                style={{ borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" }}
                              >
                                <option value="0">Tidak</option>
                                <option value="1">Ya</option>
                              </select>
                            ) : (
                              <input type="text" value={typeof raw === "string" ? raw : (raw ? String(raw) : "")}
                                onChange={(ev) => updateField(e.id, f.key, ev.target.value)}
                                className={`px-1.5 py-1 text-xs rounded border ${lowConf ? "border-amber-500/60 text-amber-700" : ""}`}
                                style={lowConf ? undefined : { borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" }} />
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {/* Banner ringkas low-confidence (port webapp): muncul kalau
                        ada field dengan confidence rendah dari parser. */}
                    {Object.values((e.data?.confidence ?? {}) as Record<string, string>).some((v) => v === "low") && (
                      <p className="px-3 pb-3 text-[11px] text-amber-700 dark:text-amber-300">
                        ⚠ Field dengan titik kuning memiliki confidence rendah — periksa sebelum menyimpan.
                      </p>
                    )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Laporan jujur — muncul setelah simpan kalau ada error / peringatan /
              file yang dilewati. Modal sengaja TIDAK auto-close supaya user
              membaca laporan. Hilang setelah user tutup modal. */}
          {savedReport && (
            <div className="px-5 py-3 border-t shrink-0 space-y-2" style={{ borderColor: "var(--border)" }}>
              {(savedReport.created > 0 || savedReport.updated > 0 || savedReport.deleted > 0) && (
                <div className="rounded-md border px-3 py-2 text-xs bg-emerald-100 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300">
                  ✓ Tersimpan: {savedReport.created} baru
                  {savedReport.updated > 0 && ` · ${savedReport.updated} ditimpa`}
                  {savedReport.deleted > 0 && ` · ${savedReport.deleted} Auftrag digantikan`}
                </div>
              )}
              {savedReport.error && (
                <div className="rounded-md border px-3 py-2 text-xs bg-red-100 dark:bg-red-950/30 border-red-300 dark:border-red-500/30 text-red-800 dark:text-red-300">
                  ✕ Gagal menyimpan: {savedReport.error}
                </div>
              )}
              {savedReport.warnings.length > 0 && (
                <div className="rounded-md border px-3 py-2 text-[11px] bg-amber-100 dark:bg-amber-950/30 border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-200">
                  <div className="font-semibold mb-1">⚠ Perhatikan ({savedReport.warnings.length})</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {savedReport.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              )}
              {savedReport.skipped.length > 0 && (
                <div className="rounded-md border px-3 py-2 text-[11px] bg-red-100 dark:bg-red-950/30 border-red-300 dark:border-red-500/30 text-red-800 dark:text-red-300">
                  <div className="font-semibold mb-1">✕ {savedReport.skipped.length} file TIDAK disimpan</div>
                  <ul className="space-y-1">
                    {savedReport.skipped.map((s, i) => (
                      <li key={i}>
                        <span className="font-mono">{s.filename}</span>
                        {s.auftragNr && s.auftragNr !== "-" && <span style={{ color: "var(--text-secondary)" }}> · {s.auftragNr}</span>}
                        <span className="block" style={{ color: "var(--text-secondary)" }}>{s.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between px-5 py-3 border-t shrink-0" style={{ borderColor: "var(--border)" }}>
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {doneEntries.length > 0
                ? `${doneEntries.length} siap disimpan${protectedEntries.length ? `, ${protectedEntries.length} dilewati` : ""}`
                : protectedEntries.length > 0
                  ? `${protectedEntries.length} dilewati`
                  : "Belum ada file"}
              {parsingCount > 0 && ` · ${parsingCount} parsing…`}
            </span>
            <div className="flex gap-2">
              <button onClick={handleClose} disabled={saving}
                className="px-3 py-1.5 rounded-md text-sm hover:bg-[var(--nav-hover-bg)] disabled:opacity-50"
                style={{ color: "var(--text-secondary)" }}>Tutup</button>
              <button
                onClick={() => void saveAll()}
                disabled={saving || doneEntries.length === 0 || parsingCount > 0}
                className="px-4 py-1.5 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-40 transition-colors">
                {saving ? "Menyimpan…" : `Simpan ${doneEntries.length || ""}`}
              </button>
            </div>
          </div>
        </div>
      </div>
      {projectInfoUpdateConfirm && (
        <ConfirmDialog
          title={
            projectInfoUpdateConfirm.reduce((sum, target) => sum + target.extractedCount, 0) === 1
              ? "Update Auftrag ke Project Info?"
              : "Update beberapa Auftrag ke Project Info?"
          }
          message={buildProjectInfoUpdateMessage(projectInfoUpdateConfirm)}
          cancelLabel="Batal"
          confirmLabel="Ya, Update ke Project Info"
          confirmVariant="primary"
          onConfirm={() => void saveAll(true)}
          onCancel={() => setProjectInfoUpdateConfirm(null)}
        />
      )}
    </>
  );
}

// ── Sub-component: ColorPickerPopover ─────────────────────────────────────────
//
// Per-kartu file color picker. Palette grid (30 warna kurasi) + native picker
// + hex input + tombol "Acak unik". Warna yang sudah dipakai oleh entry/DB lain
// di-disable supaya tidak bentrok. Diadopsi 1:1 dari webapp ExtractPDFModal.

/** Cek apakah warna hex tergolong terang (luminance > 0.55) — untuk memilih
 *  warna teks checkmark yang kontras di atas swatch. */
function isLightColor(hex: string): boolean {
  const h = hex.replace("#", "");
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  // Relative luminance (sRGB)
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.55;
}

function ColorPickerPopover({
  current,
  disabled,
  onPick,
  onRegenerate,
  onClose,
}: {
  current: string;
  /** Set warna hex (uppercase) yang sudah dipakai (di-disable di grid). */
  disabled: Set<string>;
  onPick: (color: string) => void;
  onRegenerate: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hexInput, setHexInput] = useState(current);

  useEffect(() => { setHexInput(current); }, [current]);
  useEffect(() => {
    function handleAway(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", handleAway);
    return () => document.removeEventListener("mousedown", handleAway);
  }, [onClose]);

  const cur = current.toUpperCase();
  const paletteAvailable = PROJECT_COLOR_PALETTE.filter(
    (c) => !disabled.has(c.toUpperCase()) || c.toUpperCase() === cur
  ).length;

  function commitHex(raw: string) {
    let v = raw.trim();
    if (!v.startsWith("#")) v = "#" + v;
    v = v.toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(v)) onPick(v);
  }

  return (
    <div
      ref={ref}
      onClick={(e) => e.stopPropagation()}
      className="absolute top-9 left-0 z-50 w-72 rounded-lg shadow-xl p-3 space-y-3"
      style={{ border: "1px solid var(--border)", background: "var(--bg-elevated)" }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs" style={{ color: "var(--text-muted)" }}>Pilih warna baris</span>
        <button
          onClick={onRegenerate}
          title="Generate warna unik baru (otomatis menjauhi warna terpakai)"
          className="text-[10px] px-2 py-0.5 rounded transition-colors"
          style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-subtle)"; }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
        >
          ↻ Acak unik
        </button>
      </div>

      {/* Palette grid 30 warna */}
      <div>
        <div className="grid grid-cols-8 gap-1.5">
          {PROJECT_COLOR_PALETTE.map((c) => {
            const isCurrent = c.toUpperCase() === cur;
            const isUsed = disabled.has(c.toUpperCase()) && !isCurrent;
            return (
              <button
                key={c}
                disabled={isUsed}
                onClick={() => { onPick(c); onClose(); }}
                title={isUsed ? `${c} (sudah dipakai)` : c}
                className={[
                  "w-6 h-6 rounded-md transition-transform relative",
                  isCurrent
                    ? "scale-110 ring-2 ring-offset-1 ring-[var(--border)] border-2 border-[var(--bg-elevated)]"
                    : "border border-black/20 dark:border-black/40 hover:scale-110 hover:border-black/40",
                  isUsed ? "opacity-30 cursor-not-allowed hover:scale-100" : "cursor-pointer",
                ].join(" ")}
                style={{ backgroundColor: c }}
              >
                {isCurrent && (
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold drop-shadow"
                    style={{ color: isLightColor(c) ? "#000" : "#fff" }}>✓</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 text-[10px] flex items-center justify-between" style={{ color: "var(--text-muted)" }}>
          <span>
            {paletteAvailable > 0
              ? "Abu-abu = sudah dipakai project lain."
              : "Palet habis — pakai picker custom di bawah."}
          </span>
          <span className="font-mono">{paletteAvailable}/{PROJECT_COLOR_PALETTE.length}</span>
        </div>
      </div>
      
      {/* Custom color picker — native input + hex */}
      <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
        <div className="text-[10px] uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>Custom warna</div>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={/^#[0-9A-F]{6}$/i.test(hexInput) ? hexInput : cur || "#888888"}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              setHexInput(v);
              onPick(v);
            }}
            className="h-7 w-12 rounded cursor-pointer bg-transparent border border-[var(--border)] shrink-0"
            title="Pilih dari color picker"
          />
          <input
            value={hexInput}
            onChange={(e) => setHexInput(e.target.value)}
            onBlur={(e) => commitHex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitHex((e.target as HTMLInputElement).value);
                onClose();
              }
            }}
            placeholder="#RRGGBB"
            spellCheck={false}
            className="flex-1 px-2 py-1 rounded text-xs border font-mono uppercase"
            style={{ background: "var(--input-bg)", borderColor: "var(--border)", color: "var(--input-text)" }}
          />
        </div>
        {hexInput && !/^#?[0-9A-F]{6}$/i.test(hexInput) && (
          <div className="text-[10px] text-amber-700 dark:text-amber-400">
            Format harus #RRGGBB (mis. #3B82F6).
          </div>
        )}
        {hexInput && /^#?[0-9A-F]{6}$/i.test(hexInput) &&
          disabled.has(("#" + hexInput.replace("#", "")).toUpperCase()) &&
          ("#" + hexInput.replace("#", "")).toUpperCase() !== cur && (
          <div className="text-[10px] text-amber-700 dark:text-amber-400">
            ⚠ Warna ini sudah dipakai project lain — tetap bisa dipilih tapi tidak unik.
          </div>
        )}
      </div>
    </div>
  );
}
