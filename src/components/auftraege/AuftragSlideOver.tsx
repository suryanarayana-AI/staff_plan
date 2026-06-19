"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { format } from "date-fns";
import type { Auftrag } from "@/types";
import InfoBadge from "./InfoBadge";
import ComboboxInput from "./ComboboxInput";
import MultiStaffPicker from "./MultiStaffPicker";
import { getSpareRegisterDays } from "@/lib/auftragSort";
import { SPECIALIST_OPTIONS } from "@/lib/specialistOptions";
import { pickUniqueColor as pickUniqueColorLib, PROJECT_COLOR_PALETTE } from "@/lib/colors";

// Preset opsi LOD (Level of Detail) — saran cepat di dropdown. Field tetap
// bisa diketik manual (free text) lewat ComboboxInput kalau user mau custom.
const LOD_OPTIONS = ["1:20", "1:50", "1:100", "1:200", "1:500"] as const;

// SideEditPanel + ProjectDetailFields port dari webapp/web/src/components/.
// Pattern webapp 100%:
//   • Slim header: "Edit project" + projectNo · name + X
//   • Body card: "Detail Project" + tombol Edit/Save toggle
//   • Warna Baris mini-card dengan color picker + hex input + acak unik + copy
//   • Field groups (Project Info, Tanggal & Schedule, Order, Koordinator,
//     Specialist, Catatan, Tanggal Selesai) di grid 1/2/3 cols responsive
//   • Mode default = read (display value), klik Edit → form mode (all inputs)
//   • Save = collect diff, PATCH /api/auftraege/:id once
//   • Layout mode: auftrag (subset) | full | selesai berdasarkan status

// ── Field definitions (port FIELD_GROUPS webapp) ───────────────────────────
type FieldType = "text" | "number" | "date" | "textarea" | "readonly" | "boolean";
type VirtualFieldKey = "spareRegister";
type FieldKey = keyof Auftrag | VirtualFieldKey;
type FieldDef = [label: string, key: FieldKey, type?: FieldType];
type FieldGroup = { title: string; fields: FieldDef[] };

const FIELD_GROUPS: FieldGroup[] = [
  {
    title: "Info",
    fields: [
      ["Projekt No",      "projektNo"],
      ["Projekt Name",     "projektname"],
    ],
  },
  {
    title: "",
    fields: [
      ["Koordinator",     "coordinator"],
      ["Titelblat",       "titelblat"],
    ],
  },
  {
    title: "Order",
    fields: [
      ["Format",          "format"],
      ["Bereichsleitung", "bereichsleitung"],
      ["Video",             "video", "boolean"],
      ["LOD",             "lod"],
      ["Hotlink",         "hotlink"],
    ],
  },
  {
    title: "Date & Schedule",
    fields: [
      ["To Bali",       "datenToAsia",   "date"],
      ["Send",          "datenFromAsia", "date"],
      ["To Customer",   "datenabgabe",   "date"],
      ["Hours",           "hoursTotal",   "number"],
      ["Collum",          "collum",       "number"],
      ["Tanggal Mulai", "tanggalMulai",  "date"],
      ["Overdate",      "overdateNote",  "date"],
      ["Overtime",        "overtimeNote"],
      ["Time Needed",     "timeNeeded",   "number"],
      ["Kelebihan",       "kelebihan",    "number"],
      ["Spare Register", "spareRegister", "number"],
    ],
  },
  {
    title: "Lainnya",
    fields: [
      ["Post Script",     "postScript",    "textarea"],
      ["Koordinat Ex",  "coordinatorManual"],
      ["Highlight Info",  "highlightInfo", "textarea"],
    ],
  },
  {
    title: "Specialist",
    fields: [
      ["Atap",            "specialistAtap"],
      ["Jendela / Pintu", "specialistFenster"],
      ["Umgebung",        "specialistUmgebung"],
      ["Tangga",          "specialistTangga"],
      ["Stahl",           "specialistStahl"],
      ["Pipa",            "specialistPipa"],
      ["Lantai",          "specialistLantai"],
    ],
  },
  {
    title: "",
    fields: [
      ["Tanggal Selesai", "completedAt", "date"],
    ],
  },
];

const PROJECT_INFO_FIELD_GROUPS: FieldGroup[] = [
  {
    title: "Info",
    fields: [
      ["Projekt No", "projektNo"],
      ["Projekt Name", "projektname"],
    ],
  },
  {
    title: "",
    fields: [
      ["Koordinator", "coordinator"],
      ["Titelblat", "titelblat"],
    ],
  },
  {
    title: "Order",
    fields: [
      ["Format", "format"],
      ["Bereichsleitung", "bereichsleitung"],
      ["LOD", "lod"], 
      ["Video", "video", "boolean"],
    ],
  },
  {
    title: "Date & Schedule",
    fields: [
      ["To Bali", "datenToAsia", "date"],
      ["Send", "datenFromAsia", "date"],
      ["To Customer", "datenabgabe", "date"],
      ["Hours", "hoursTotal", "number"], 
      ["Collum", "collum", "number"],
      ["Tanggal Mulai", "tanggalMulai", "date"],
      ["Spare Register", "spareRegister", "number"],
    ],
  },
  {
    title: "",
    fields: [
      ["Overdate", "overdateNote", "date"],
      ["Overtime", "overtimeNote"],
      ["Hotlink", "hotlink"],
    ],
  },
  {
    title: "Specialist",
    fields: [
      ["Atap", "specialistAtap"],
      ["Jendela / Pintu", "specialistFenster"],
      ["Umgebung", "specialistUmgebung"],
      ["Tangga", "specialistTangga"],
      ["Stahl", "specialistStahl"],
      ["Pipa", "specialistPipa"],
      ["Lantai", "specialistLantai"],
    ],
  },
  {
    title: "Catatan",
    fields: [
      ["Keterangan", "bemerkungen", "textarea"],
    ],
  },
  {
    title: "",
    fields: [
      ["Tanggal Selesai", "completedAt", "date"],
    ],
  },
];

const ALL_FIELDS: FieldDef[] = [
  ...FIELD_GROUPS.flatMap((g) => g.fields),
  ...PROJECT_INFO_FIELD_GROUPS.flatMap((g) => g.fields),
];

// Auftrag layout (mode AUFTRAG) — subset field sesuai AUFTRAG_COLUMNS webapp
const AUFTRAG_FIELD_KEYS = new Set<string>([
  "projektNo", "projektname",
  "format", "bereichsleitung", "video", "lod",
  "datenToAsia", "datenFromAsia", "datenabgabe", "tanggalMulai", "spareRegister",
  "hoursTotal", "collum", "timeNeeded", "kelebihan",
  "titelblat", "postScript", "highlightInfo",
  "coordinator", "coordinatorManual",
  "bemerkungen", "ket",
]);

export type LayoutMode = "auftrag" | "full" | "selesai";

function getGroupsForLayout(mode: LayoutMode) {
  if (mode === "auftrag") {
    return FIELD_GROUPS
      .map((g) => ({ ...g, fields: g.fields.filter(([, k]) => AUFTRAG_FIELD_KEYS.has(String(k))) }))
      .filter((g) => g.fields.length > 0);
  }
  const showCompletedAt = mode === "selesai";
  return PROJECT_INFO_FIELD_GROUPS
    .map((g) => ({ ...g, fields: g.fields.filter(([, k]) => showCompletedAt || k !== "completedAt") }))
    .filter((g) => g.fields.length > 0);
}

// Status workflow → layout mode mapping (port webapp USES_AUFTRAG_LAYOUT logic)
function statusToLayout(status: string): LayoutMode {
  if (status === "AUFTRAG") return "auftrag";
  if (status === "SELESAI") return "selesai";
  return "full";
}

// Date helpers: tampil/edit sebagai dd.mm.yyyy, simpan tetap ISO untuk DB.
function dateFromValue(s: string | null | undefined): Date | null {
  const raw = (s ?? "").trim();
  if (!raw) return null;

  const bareIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (bareIso) {
    const d = new Date(Number(bareIso[1]), Number(bareIso[2]) - 1, Number(bareIso[3]));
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
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function dateToInputDisplay(s: string | null | undefined): string {
  if (!s) return "";
  const d = dateFromValue(s);
  return d ? format(d, "dd.MM.yyyy") : s;
}

function dateToPickerValue(s: string | null | undefined): string {
  const d = dateFromValue(s);
  return d ? format(d, "yyyy-MM-dd") : "";
}

function dateToStableIso(d: Date): string {
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString();
}

function dateToIso(s: string): string | null {
  const raw = s.trim();
  if (!raw) return "";
  const d = dateFromValue(raw);
  return d ? dateToStableIso(d) : null;
}

function spareRegisterFromDates(datenToAsia: string | null | undefined, tanggalMulai: string | null | undefined): string {
  const toBali = dateFromValue(datenToAsia);
  const start = dateFromValue(tanggalMulai);
  if (!toBali || !start) return "";
  toBali.setHours(0, 0, 0, 0);
  start.setHours(0, 0, 0, 0);
  return String(Math.round((toBali.getTime() - start.getTime()) / 86400000));
}

function tanggalMulaiFromSpareRegister(datenToAsia: string | null | undefined, spareRegister: string): string | null {
  const toBali = dateFromValue(datenToAsia);
  const days = Number(spareRegister);
  if (!toBali || spareRegister.trim() === "" || !Number.isFinite(days)) return null;
  const start = new Date(toBali);
  start.setDate(start.getDate() - days);
  return dateToStableIso(start);
}

// pickUniqueColor + PROJECT_COLOR_PALETTE di-import dari @/lib/colors —
// pakai algoritma redmean + golden-angle penuh (sama dengan webapp), bukan
// preset 8-color minimalis. Alias di sini untuk backward compat di file.
const pickUniqueColor = pickUniqueColorLib;

// ── Sub-components ────────────────────────────────────────────────────────

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="col-span-full flex items-center gap-3 mt-1 mb-1">
      <span className="text-[10px] uppercase tracking-widest font-semibold opacity-50">
        {children}
      </span>
      <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
    </div>
  );
}

function DateTextInput({
  value,
  onChange,
  className,
  style,
}: {
  value: string;
  onChange: (v: string) => void;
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
        value={dateToInputDisplay(value)}
        onChange={(e) => onChange(e.target.value)}
        className={`${className} pr-9`}
        style={style}
      />
      <input
        ref={pickerRef}
        type="date"
        value={dateToPickerValue(value)}
        onChange={(e) => onChange(e.target.value ? dateToIso(e.target.value) ?? "" : "")}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute h-px w-px opacity-0"
      />
      <button
        type="button"
        onClick={openPicker}
        title="Pilih tanggal"
        className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100"
        style={{ color: "var(--input-text)" }}
      >
        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
        </svg>
      </button>
    </div>
  );
}

function FieldInput({
  field, value, confidence, onChange,
}: {
  field: FieldDef;
  value: string;
  confidence?: string;
  onChange: (v: string) => void;
}) {
  const [, key, type] = field;
  const isLow = confidence === "low";
  const baseCls = [
    "w-full px-2.5 py-1.5 rounded-md text-sm border outline-none transition-colors",
    "focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30",
    isLow ? "border-amber-500/60 text-amber-700" : "",
  ].filter(Boolean).join(" ");
  const borderStyle: React.CSSProperties = isLow
    ? {}
    : { borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" };

  if (type === "readonly") {
    return (
      <div
        className="w-full px-2.5 py-1.5 rounded-md text-sm border opacity-80 select-text"
        style={{ background: "var(--background)", borderColor: "var(--border)" }}
        title="Auto-recorded oleh sistem — tidak bisa diubah manual"
      >
        {value || <span className="italic opacity-40">—</span>}
      </div>
    );
  }

  // Field "coordinator" → MultiStaffPicker (sumber Employee + prioritas jabatan
  // Koordinator). Bukan text input mentah supaya konsisten dengan UI extract.
  if (String(key) === "coordinator") {
    return <MultiStaffPicker value={value} onChange={onChange} />;
  }

  // Field "lod" → ComboboxInput dengan preset LOD (1:20 … 1:500), tetap bisa
  // diketik manual untuk skala custom.
  if (String(key) === "lod") {
    return (
      <ComboboxInput
        value={value}
        options={LOD_OPTIONS}
        onChange={onChange}
        placeholder="Pilih atau ketik manual…"
        className={baseCls}
        style={borderStyle}
      />
    );
  }

  // Specialist fields → ComboboxInput dengan preset options
  const specialistOpts = SPECIALIST_OPTIONS[String(key)];
  if (specialistOpts) {
    return (
      <ComboboxInput
        value={value}
        options={specialistOpts}
        onChange={onChange}
        placeholder="Pilih atau ketik manual…"
        className={baseCls}
      />
    );
  }

  if (type === "textarea") {
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        className={baseCls + " resize-y min-h-[60px]"}
        style={borderStyle}
      />
    );
  }
  if (type === "boolean") {
    const checked = value === "true";
    return (
      <button
        type="button"
        onClick={() => onChange(checked ? "false" : "true")}
        className="inline-flex h-8 w-fit items-center gap-2 rounded-md border px-2.5 text-sm transition-colors"
        style={{ borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" }}
      >
        <span
          className={`flex h-4 w-4 items-center justify-center rounded border ${checked ? "border-emerald-500 bg-emerald-500" : "border-gray-400"}`}
        >
          {checked && (
            <svg className="h-3 w-3 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          )}
        </span>
        {checked ? "Ya" : "Tidak"}
      </button>
    );
  }
  if (type === "date") {
    return (
      <DateTextInput
        value={value}
        onChange={onChange}
        className={baseCls}
        style={borderStyle}
      />
    );
  }
  return (
    <input
      type={type === "number" ? "number" : "text"}
      step={type === "number" ? "any" : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={baseCls}
      style={borderStyle}
    />
  );
}

function FieldDisplay({ value, confidence, type }: { value: string; confidence?: string; type?: FieldType }) {
  const isLow = confidence === "low";
  if (type === "boolean") {
    const checked = value === "true";
    return (
      <div className={`text-sm py-1.5 ${checked ? "text-emerald-600" : "opacity-40"}`}>
        {checked ? "Ya" : "Tidak"}
      </div>
    );
  }
  const empty = !value || value === "-";
  const displayValue = type === "date" ? dateToInputDisplay(value) : value;
  return (
    <div
      title={confidence ? `Confidence: ${confidence}` : undefined}
      className={`text-sm py-1.5 whitespace-pre-wrap break-words ${isLow ? "text-amber-700" : ""} ${empty ? "opacity-40" : ""}`}
    >
      {empty ? "—" : displayValue}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────

type Props = {
  auftrag: Auftrag | null;
  onClose: () => void;
  onSaved: (updated: Auftrag) => void;
  onDelete?: (id: string) => void;
  mode?: "edit" | "create";
};

export default function AuftragSlideOver({
  auftrag, onClose, onSaved, onDelete, mode = "edit",
}: Props) {
  const isCreate = mode === "create";
  const [editing, setEditing] = useState(isCreate);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const confidenceJson = auftrag?.confidenceJson ?? "";

  // Parse confidence dari JSON string
  const confidence: Record<string, string> = useMemo(() => {
    if (!confidenceJson) return {};
    try { return JSON.parse(confidenceJson); } catch { return {}; }
  }, [confidenceJson]);

  // Initial values snapshot — untuk diff PATCH & Cancel
  const initial: Record<string, string> = useMemo(() => {
    const o: Record<string, string> = { rowColor: auftrag?.rowColor ?? "" };
    if (auftrag) {
      for (const [, key] of ALL_FIELDS) {
        if (key === "spareRegister") {
          const days = getSpareRegisterDays(auftrag);
          o.spareRegister = days === null ? "" : String(days);
          continue;
        }
        const v = key === "projektNo" && !auftrag.projektNo ? auftrag.auftragNr : auftrag[key];
        o[String(key)] = v == null ? "" : String(v);
      }
    }
    return o;
  }, [auftrag]);

  const [values, setValues] = useState<Record<string, string>>(initial);

  // Re-sync saat auftrag berubah (open new row, atau setelah save)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!editing) setValues(initial); }, [initial, editing]);

  // Esc untuk tutup
  useEffect(() => {
    if (!auftrag) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape" && !pending) onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [auftrag, onClose, pending]);

  // Body scroll lock
  useEffect(() => {
    if (!auftrag) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [auftrag]);

  if (!auftrag) return null;

  const layoutMode = statusToLayout(auftrag.status);
  const groups = getGroupsForLayout(layoutMode);

  function setField(key: string, val: string) {
    setValues((v) => {
      const next = { ...v, [key]: val };
      if (key === "spareRegister") {
        const tanggalMulai = tanggalMulaiFromSpareRegister(next.datenToAsia, val);
        if (tanggalMulai !== null) next.tanggalMulai = tanggalMulai;
      } else if (key === "datenToAsia" || key === "tanggalMulai") {
        next.spareRegister = spareRegisterFromDates(
          key === "datenToAsia" ? val : next.datenToAsia,
          key === "tanggalMulai" ? val : next.tanggalMulai
        );
      } else if (key === "hoursTotal") {
        // Auto-isi Collum = Hours / 8 (1 collum = 8 jam kerja). Kosong jika Hours kosong/invalid.
        const hours = Number(val);
        next.collum =
          val.trim() !== "" && Number.isFinite(hours)
            ? String(Math.round((hours / 8) * 100) / 100)
            : "";
      }
      return next;
    });
  }

  function startEdit() { setValues(initial); setError(null); setEditing(true); }
  function cancelEdit() {
    setValues(initial);
    setError(null);
    if (isCreate) onClose();
    else setEditing(false);
  }

  async function copyRowColor() {
    const hex = values.rowColor;
    if (!hex) return;
    try {
      await navigator.clipboard.writeText(hex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  }

  async function randomizeColor() {
    try {
      const list = await (await fetch("/api/auftraege")).json();
      const used = new Set<string>(
        (list as Auftrag[]).map((a) => (a.rowColor || "").toUpperCase()).filter(Boolean)
      );
      used.delete((values.rowColor || "").toUpperCase());
      setField("rowColor", pickUniqueColor(used));
    } catch {
      setError("Gagal mengambil daftar warna terpakai");
    }
  }

  function save() {
    if (!auftrag) return;
    const patch: Record<string, unknown> = {};
    for (const [, key, type] of ALL_FIELDS) {
      const k = String(key);
      if (k === "spareRegister") {
        if ((values[k] ?? "").trim() !== "") {
          const n = Number(values[k]);
          if (!Number.isFinite(n)) {
            setError(`Field "${k}" harus angka`);
            return;
          }
          if (!dateFromValue(values.datenToAsia)) {
            setError('Field "datenToAsia" wajib diisi untuk menghitung Spare Register.');
            return;
          }
        }
        continue;
      }
      if (!isCreate && values[k] === initial[k]) continue;
      if (type === "number") {
        const n = Number(values[k]);
        if (Number.isNaN(n)) { setError(`Field "${k}" harus angka`); return; }
        patch[k] = n;
      } else if (type === "boolean") {
        patch[k] = values[k] === "true";
      } else if (type === "date") {
        const iso = dateToIso(values[k] ?? "");
        if (iso === null) {
          setError(`Field "${k}" harus format dd.mm.yyyy.`);
          return;
        }
        patch[k] = iso;
      } else {
        patch[k] = values[k];
      }
    }
    if (isCreate || values.rowColor !== initial.rowColor) {
      patch.rowColor = values.rowColor || null;
    }
    if (isCreate) {
      const auftragNr = String(patch.projektNo ?? "").trim();
      if (!auftragNr) {
        setError("Projekt No wajib diisi.");
        return;
      }
      const createStatus = auftrag.status === "PROJECT_INFO" ? "PROJECT_INFO" : "AUFTRAG";
      patch.auftragNr = auftragNr;
      patch.projektNo = auftragNr;
      patch.status = createStatus;
      patch.docType = createStatus === "PROJECT_INFO" ? "project_info" : "auftrag";
    }
    if (Object.keys(patch).length === 0) { setEditing(false); return; }

    setError(null);
    startTransition(async () => {
      const res = await fetch(isCreate ? "/api/auftraege" : `/api/auftraege/${auftrag.id}`, {
        method: isCreate ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        let message = `Gagal menyimpan: HTTP ${res.status}`;
        try {
          const detail = await res.json();
          if (res.status === 409 && isCreate) {
            message = `Projekt No "${String(patch.auftragNr)}" sudah ada. Gunakan nomor lain.`;
          } else if (detail?.error) {
            message = String(detail.error);
          }
        } catch { /* ignore */ }
        setError(message);
        return;
      }
      const updated = await res.json();
      onSaved(updated);
      if (isCreate) onClose();
      else setEditing(false);
    });
  }

  function colSpanClass(type?: FieldType): string {
    if (type === "textarea") return "md:col-span-2 lg:col-span-3";
    return "";
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity"
        onClick={() => !pending && onClose()}
        aria-label="Tutup panel edit"
      />

      {/* Panel slide-in dari kanan */}
      <aside
        className="fixed top-0 right-0 z-50 h-full w-full max-w-[780px] shadow-2xl flex flex-col animate-slide-in-right"
        style={{ background: "var(--card)", borderLeft: "1px solid var(--border)" }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={isCreate ? "Input Project Manual" : "Edit Project"}
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-3 border-b flex items-center justify-between" style={{ borderColor: "var(--border)" }}>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-widest opacity-50">
              {isCreate ? "Input Project Manual" : "Edit Project"}
            </div>
            <div className="text-sm font-medium truncate">
              <span className="font-mono opacity-70">{isCreate ? values.projektNo || "-" : auftrag.auftragNr || "-"}</span>
              <span className="mx-2 opacity-30">·</span>
              <span>{isCreate ? values.projektname || "-" : auftrag.projektname || "-"}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Tutup (Esc)"
            className="shrink-0 w-8 h-8 flex items-center justify-center rounded-md transition-colors hover:bg-[var(--nav-hover-bg)]"
            style={{ color: "var(--text-muted)" }}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content — scrollable. Konten langsung di atas surface panel (satu
            container) — TANPA .card pembungkus lagi agar tidak kotak-dalam-kotak. */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
            {/* Header: title + action buttons */}
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="font-medium text-base">{isCreate ? "Input Project Manual" : "Detail Project"}</h2>
              {!editing ? (
                <button
                  onClick={startEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors"
                  style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
                  onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-subtle)"; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
                >
                  <span aria-hidden>✎</span> Edit
                </button>
              ) : (
                <div className="flex gap-2">
                  <button
                    onClick={cancelEdit}
                    disabled={pending}
                    className="px-3 py-1.5 rounded-md text-sm disabled:opacity-50 transition-colors"
                    style={{ background: "var(--bg-subtle)", color: "var(--text-secondary)" }}
                    onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-subtle)"; }}
                  >
                    Batal
                  </button>
                  <button
                    onClick={save}
                    disabled={pending}
                    className="px-4 py-1.5 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors"
                  >
                    {pending ? "Menyimpan…" : "Simpan"}
                  </button>
                </div>
              )}
            </div>

            {/* Warna Baris — mini-card */}
            <div className="rounded-md border p-3 flex items-center flex-wrap gap-3" style={{ borderColor: "var(--border)", background: "var(--background)" }}>
              <div className="flex items-center gap-2 text-xs opacity-70 w-24 shrink-0">
                <button
                  type="button"
                  onClick={copyRowColor}
                  disabled={!values.rowColor}
                  title={values.rowColor ? `Klik untuk salin ${values.rowColor}` : "Tidak ada warna"}
                  className={`inline-block w-3.5 h-3.5 rounded-full border border-black/40 transition-transform ${
                    values.rowColor ? "cursor-pointer hover:scale-125" : "cursor-default"
                  }`}
                  style={{ backgroundColor: values.rowColor || "transparent" }}
                />
                Warna baris
              </div>
              {editing ? (
                <>
                  {/* Palette grid 30 warna — quick pick. Warna terpilih bertanda ring putih. */}
                  <div className="w-full grid grid-cols-10 gap-1.5 mb-1">
                    {PROJECT_COLOR_PALETTE.map((c) => {
                      const isCurrent = c.toUpperCase() === (values.rowColor || "").toUpperCase();
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setField("rowColor", c)}
                          title={c}
                          className={[
                            "w-5 h-5 rounded-md border transition-transform",
                            isCurrent
                              ? "border-white scale-110 ring-2 ring-white/40"
                              : "border-black/30 hover:scale-110",
                          ].join(" ")}
                          style={{ backgroundColor: c }}
                        />
                      );
                    })}
                  </div>
                  <input
                    type="color"
                    value={/^#[0-9A-Fa-f]{6}$/.test(values.rowColor) ? values.rowColor : "#888888"}
                    onChange={(e) => setField("rowColor", e.target.value.toUpperCase())}
                    className="h-7 w-12 rounded cursor-pointer bg-transparent"
                    style={{ border: "1px solid var(--border)" }}
                    title="Pilih warna (custom)"
                  />
                  <input
                    value={values.rowColor}
                    onChange={(e) => setField("rowColor", e.target.value)}
                    placeholder="#RRGGBB"
                    className="px-2 py-1 rounded text-xs border w-28 font-mono"
                    style={{ borderColor: "var(--border)", background: "var(--input-bg)", color: "var(--input-text)" }}
                  />
                  <button
                    onClick={randomizeColor}
                    className="text-xs px-2 py-1 rounded transition-colors"
                    style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
                    onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-subtle)"; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
                    title="Acak warna unik (paling jauh dari warna terpakai)"
                  >
                    ↻ Acak unik
                  </button>
                  {values.rowColor && (
                    <button
                      type="button"
                      onClick={copyRowColor}
                      title="Salin hex ke clipboard"
                      className="text-xs px-2 py-1 rounded-md border inline-flex items-center gap-1 transition-colors"
                      style={{ background: "var(--bg-subtle)", borderColor: "var(--border)", color: "var(--text-secondary)" }}
                      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-subtle)"; }}
                    >
                      {copied ? <span className="text-emerald-600">✓ Tersalin</span> : <><span aria-hidden>📋</span><span>Copy</span></>}
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={copyRowColor}
                  disabled={!values.rowColor}
                  title={values.rowColor ? "Klik untuk salin hex ke clipboard" : "Tidak ada warna"}
                  className={`font-mono text-xs inline-flex items-center gap-1.5 transition-colors ${
                    values.rowColor ? "opacity-70 hover:opacity-100 cursor-pointer" : "opacity-40 cursor-default"
                  }`}
                >
                  <span>{values.rowColor || "—"}</span>
                  {values.rowColor && (copied ? <span className="text-emerald-600">✓ Tersalin</span> : <span aria-hidden className="text-[10px] opacity-50">📋 klik untuk copy</span>)}
                </button>
              )}
            </div>

            {/* Error banner */}
            {error && (
              <div className="px-3 py-2 rounded bg-red-100 dark:bg-red-900/25 border border-red-200 dark:border-red-700/50 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {/* Fields grouped */}
            <div className="space-y-5">
              {groups.map((group, i) => (
                <section key={group.title || `group-${i}`}>
                  <SectionHeading>{group.title}</SectionHeading>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-3 mt-2">
                    {group.fields.map((field) => {
                      const [label, key, type] = field;
                      const k = String(key);
                      const conf = confidence[k];
                      return (
                        <div key={k} className={`flex flex-col gap-1 min-w-0 ${colSpanClass(type)}`}>
                          <label className="text-[11px] uppercase tracking-wide opacity-60 flex items-center gap-1.5">
                            {label}
                            {conf === "low" && (
                              <InfoBadge
                                ariaLabel="Confidence rendah"
                                icon={<span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400" />}
                                content={
                                  <>
                                    <div className="font-semibold mb-1">Confidence rendah</div>
                                    <div className="opacity-80">
                                      Parser PDF tidak yakin dengan nilai field ini. Periksa
                                      manual sebelum simpan.
                                    </div>
                                  </>
                                }
                              />
                            )}
                          </label>
                          {editing ? (
                            <FieldInput
                              field={field}
                              value={values[k] ?? ""}
                              confidence={conf}
                              onChange={(next) => setField(k, next)}
                            />
                          ) : (
                            <FieldDisplay value={values[k] ?? ""} confidence={conf} type={type} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>

          {/* Footer aksi — di bawah konten */}
          {!isCreate && onDelete && (
          <div className="mt-4 flex items-center gap-2 flex-wrap">
            <button
              onClick={() => onDelete(auftrag.id)}
              className="ml-auto flex items-center gap-1.5 rounded-md border border-red-200 dark:border-red-700/50 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-100 dark:hover:bg-red-900/20 transition-colors"
              style={{ background: "var(--bg-elevated)" }}
            >
              🗑 Hapus
            </button>
          </div>
          )}
        </div>
      </aside>
    </>
  );
}
