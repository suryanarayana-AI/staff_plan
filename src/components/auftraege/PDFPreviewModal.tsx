"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { format } from "date-fns";
import ComboboxInput from "./ComboboxInput";
import { SPECIALIST_OPTIONS } from "@/lib/specialistOptions";

// PDFPreviewModal — port webapp/web/src/components/ExtractPDFModal.tsx pattern.
// Adapted ke single-file flow staff_plan (FastAPI tidak di-port, parser tetap
// pakai script Python existing di /api/auftraege/extract-pdf).
//
// Webapp visual pattern yang di-port:
//   • Header "Ekstrak PDF" + subtitle context
//   • Dropzone box dengan drag & drop + big 📄 icon
//   • Confidence dots di field labels (low/medium/high)
//   • Layout rounded-xl max-w-2xl center
//   • CSS vars (--card, --border, --accent)

export type ExtractedAuftrag = {
  auftragNr?: string;
  projektNo?: string;
  projektname?: string;
  projektort?: string;
  bereichsleitung?: string;
  coordinator?: string;
  format?: string;
  lod?: string;
  titelblat?: string;
  hotlink?: string;
  hoursTotal?: number;
  collum?: number;
  timeNeeded?: number;
  kelebihan?: number;
  datenToAsia?: string | null;
  datenFromAsia?: string | null;
  datenabgabe?: string | null;
  tanggalMulai?: string | null;
  bemerkungen?: string;
  video?: boolean;
  [k: string]: unknown;
};

type Confidence = "high" | "medium" | "low";

function computeConfidence(v: unknown): Confidence {
  if (v == null || v === "") return "low";
  if (typeof v === "string") {
    const s = v.trim();
    if (!s || s === "-" || s === "?" || /^N\/?A$/i.test(s)) return "low";
    if (s.length < 3) return "medium";
    return "high";
  }
  if (typeof v === "number") return v === 0 ? "low" : "high";
  if (typeof v === "boolean") return "high";
  return "medium";
}

// ConfidenceDot — port webapp pattern. Hanya tampil saat low/medium (high
// dihilangkan supaya UI tidak terlalu ramai untuk field yang sudah pasti).
function ConfidenceDot({ level }: { level: Confidence }) {
  if (level === "high") return null;
  const color = level === "low" ? "bg-amber-400" : "bg-amber-200";
  return (
    <span
      title={`Confidence: ${level}`}
      className={`inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle ${color}`}
    />
  );
}

type FieldDef = {
  key: keyof ExtractedAuftrag;
  label: string;
  type: "text" | "number" | "date" | "combobox";
  options?: readonly string[];
};

// Preview fields — sama pattern dengan webapp PREVIEW_FIELDS_AUFTRAG.
// Specialist fields pakai combobox (dropdown preset + free text) sama seperti
// AuftragSlideOver, supaya user bisa langsung pilih saat review hasil parse.
const PREVIEW_FIELDS: FieldDef[] = [
  { key: "auftragNr",       label: "Auftrag No",      type: "text" },
  { key: "projektNo",       label: "Projekt ID",      type: "text" },
  { key: "projektname",     label: "Nama Proyek",     type: "text" },
  { key: "projektort",      label: "Ort / Lokasi",    type: "text" },
  { key: "bereichsleitung", label: "Bereichsleitung", type: "text" },
  { key: "coordinator",     label: "Coordinator",     type: "text" },
  { key: "format",          label: "Format",          type: "text" },
  { key: "lod",             label: "LOD",             type: "text" },
  { key: "titelblat",       label: "Titelblat",       type: "text" },
  { key: "datenToAsia",     label: "To Bali",         type: "date" },
  { key: "datenFromAsia",   label: "From Bali",       type: "date" },
  { key: "datenabgabe",     label: "To Customer",     type: "date" },
  { key: "tanggalMulai",    label: "Tanggal Mulai",   type: "date" },
  { key: "hoursTotal",      label: "Hours",           type: "number" },
  { key: "collum",          label: "Collum",          type: "number" },
  { key: "timeNeeded",      label: "Time Needed",     type: "number" },
  { key: "kelebihan",       label: "Kelebihan",       type: "number" },
  { key: "specialistAtap",     label: "Spec: Atap",     type: "combobox", options: SPECIALIST_OPTIONS.specialistAtap },
  { key: "specialistFenster",  label: "Spec: Fenster",  type: "combobox", options: SPECIALIST_OPTIONS.specialistFenster },
  { key: "specialistUmgebung", label: "Spec: Umgebung", type: "combobox", options: SPECIALIST_OPTIONS.specialistUmgebung },
  { key: "specialistTangga",   label: "Spec: Tangga",   type: "combobox", options: SPECIALIST_OPTIONS.specialistTangga },
  { key: "specialistStahl",    label: "Spec: Stahl",    type: "combobox", options: SPECIALIST_OPTIONS.specialistStahl },
  { key: "specialistPipa",     label: "Spec: Pipa",     type: "combobox", options: SPECIALIST_OPTIONS.specialistPipa },
  { key: "specialistLantai",   label: "Spec: Lantai",   type: "combobox", options: SPECIALIST_OPTIONS.specialistLantai },
];

function toInputDate(v: unknown): string {
  if (!v || typeof v !== "string") return "";
  try { return format(new Date(v), "yyyy-MM-dd"); } catch { return ""; }
}

type Props = {
  initial: ExtractedAuftrag;
  filename?: string;
  saving?: boolean;
  onCancel: () => void;
  onSave: (final: ExtractedAuftrag) => void;
  /** Optional: trigger re-parse dengan file baru (drag & drop sebagai input alternatif). */
  onReparse?: (file: File) => void;
};

export default function PDFPreviewModal({ initial, filename, saving, onCancel, onSave, onReparse }: Props) {
  const [data, setData] = useState<ExtractedAuftrag>(initial);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Esc untuk tutup
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onCancel(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onCancel, saving]);

  // Re-sync saat initial berubah (mis. user drag PDF baru → re-parse)
  useEffect(() => { setData(initial); }, [initial]);

  const summary = useMemo(() => {
    let high = 0, medium = 0, low = 0;
    for (const f of PREVIEW_FIELDS) {
      const c = computeConfidence(data[f.key]);
      if (c === "high") high++;
      else if (c === "medium") medium++;
      else low++;
    }
    return { high, medium, low, total: PREVIEW_FIELDS.length };
  }, [data]);

  function updateField(key: keyof ExtractedAuftrag, value: unknown) {
    setData((prev) => ({ ...prev, [key]: value }));
  }

  // Drag & drop handler — port webapp pattern
  const handleDrop = useCallback((ev: DragEvent<HTMLDivElement>) => {
    ev.preventDefault();
    setDragOver(false);
    if (!onReparse) return;
    const files = ev.dataTransfer.files;
    const pdf = Array.from(files).find((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (pdf) onReparse(pdf);
  }, [onReparse]);

  return (
    <>
      {/* Backdrop — standar website staff_plan: bg-black/50 + blur (selaras
          dengan modal Planning & dialog lain), bukan /60 webapp. */}
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
        onClick={() => !saving && onCancel()}
      />

      {/* Dialog — webapp pattern max-w-2xl, max-h-[90vh], rounded-xl */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div
          className="pointer-events-auto w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl shadow-2xl"
          style={{ background: "var(--background)", border: "1px solid var(--border)" }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between px-5 py-4 border-b shrink-0"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="min-w-0">
              <h2 className="font-semibold">Ekstrak PDF</h2>
              <p className="text-xs opacity-50 mt-0.5 truncate">
                Periksa hasil ekstraksi, edit kalau perlu, lalu simpan sebagai Auftrag baru.
              </p>
            </div>
            <button
              onClick={() => !saving && onCancel()}
              disabled={saving}
              className="p-1.5 rounded hover:bg-[var(--card)] opacity-60 hover:opacity-100 disabled:opacity-30 text-lg transition-colors"
              aria-label="Tutup"
            >
              ✕
            </button>
          </div>

          {/* Body scroll */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {/* Filename + confidence summary */}
            <div
              className="mb-4 flex items-center gap-3 px-3 py-2 rounded-md text-xs"
              style={{ background: "var(--card)", border: "1px solid var(--border)" }}
            >
              <span className="text-base shrink-0" aria-hidden>📄</span>
              <span className="flex-1 truncate font-mono opacity-80" title={filename}>
                {filename || "auftrag.pdf"}
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700">
                <span className="w-1 h-1 rounded-full bg-emerald-500" />{summary.high}
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700">
                <span className="w-1 h-1 rounded-full bg-amber-400" />{summary.medium}
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-700">
                <span className="w-1 h-1 rounded-full bg-red-400" />{summary.low}
              </span>
            </div>

            {/* Dropzone — drag & drop replacement file (optional, webapp pattern) */}
            {onReparse && (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-lg border-2 border-dashed p-4 text-center cursor-pointer transition-colors mb-4 ${
                  dragOver ? "border-blue-500 bg-blue-500/5" : ""
                }`}
                style={!dragOver ? { borderColor: "var(--border)" } : undefined}
                onMouseEnter={e => { if (!dragOver) (e.currentTarget as HTMLDivElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { if (!dragOver) (e.currentTarget as HTMLDivElement).style.background = ""; }}
              >
                <div className="text-2xl mb-1 opacity-60">📄</div>
                <p className="text-xs font-medium">
                  {dragOver ? "Lepaskan PDF untuk ganti" : "Seret PDF lain ke sini untuk re-parse"}
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onReparse(f);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                />
              </div>
            )}

            {/* Fields preview — grid 2 cols dengan label uppercase + confidence dot */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
              {PREVIEW_FIELDS.map((f) => {
                const raw = data[f.key];
                const conf = computeConfidence(raw);
                return (
                  <div key={String(f.key)} className="flex flex-col gap-1 min-w-0">
                    <label className="text-[11px] uppercase tracking-wide opacity-60 flex items-center">
                      {f.label}
                      <ConfidenceDot level={conf} />
                    </label>
                    {f.type === "date" ? (
                      <input
                        type="date"
                        value={toInputDate(raw)}
                        onChange={(e) => updateField(f.key, e.target.value ? new Date(e.target.value).toISOString() : null)}
                        className="w-full px-2.5 py-1.5 rounded-md text-sm border outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 font-mono"
                        style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: conf === "low" ? "rgb(245 158 11 / 0.6)" : "var(--border)" }}
                      />
                    ) : f.type === "number" ? (
                      <input
                        type="number"
                        value={typeof raw === "number" ? raw : (raw ? Number(raw) : 0)}
                        onChange={(e) => updateField(f.key, Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-md text-sm border outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 font-mono"
                        style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: conf === "low" ? "rgb(245 158 11 / 0.6)" : "var(--border)" }}
                      />
                    ) : f.type === "combobox" ? (
                      <ComboboxInput
                        value={typeof raw === "string" ? raw : (raw ? String(raw) : "")}
                        options={f.options ?? []}
                        onChange={(next) => updateField(f.key, next)}
                        placeholder="Pilih atau ketik…"
                        className="w-full px-2.5 py-1.5 rounded-md text-sm border outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
                        historyKey={`specialist:${f.key}`}
                        style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: "var(--border)" } as React.CSSProperties}
                      />
                    ) : (
                      <input
                        type="text"
                        value={typeof raw === "string" ? raw : (raw ? String(raw) : "")}
                        onChange={(e) => updateField(f.key, e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-md text-sm border outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
                        style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: conf === "low" ? "rgb(245 158 11 / 0.6)" : "var(--border)" }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer aksi */}
          <div
            className="shrink-0 flex items-center justify-end gap-2 px-5 py-3 border-t"
            style={{ borderColor: "var(--border)" }}
          >
            <button
              onClick={() => !saving && onCancel()}
              disabled={saving}
              className="px-3 py-1.5 rounded-md text-sm hover:bg-[var(--card)] disabled:opacity-50 transition-colors"
            >
              Batal
            </button>
            <button
              onClick={() => onSave(data)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {saving ? (
                <>
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                    <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                  </svg>
                  Menyimpan…
                </>
              ) : (
                <>✓ Simpan Auftrag</>
              )}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
