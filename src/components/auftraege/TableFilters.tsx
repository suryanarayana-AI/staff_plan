"use client";

/* eslint-disable react-hooks/refs --
   Helper pill() menempelkan ref ke <button> sebagai anchor AnchoredPortal
   (dropdown). Ref hanya DIPASANG, tidak pernah dibaca (.current) saat render,
   jadi peringatan react-hooks/refs di sini false-positive. */

import { useMemo, useRef, useState, type RefObject } from "react";
import AnchoredPortal from "./AnchoredPortal";

// Ikon funnel — gaya selaras dgn ikon toolbar lain (h-3.5, stroke-2, 24-grid).
function FilterIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" />
    </svg>
  );
}

// TableFilters port pattern dari webapp/web/src/components/TableFilters.tsx.
// Pill-based filter UI:
//   • Pill aktif = filter applied (Koord / Format / Bereichs / Doc Type)
//     • Pill body = label : valueText (truncate)
//     • Pill X button = clear filter
//     • Click pill body = open popover untuk edit
//   • "+ Tambah filter" pill = add new filter
//   • "Hapus semua filter" link = clear all
//   • Popover via AnchoredPortal (multi-select dengan checkbox)

export type AuftragFilterState = {
  bereichsleitung: string[];
  format: string[];
  coordinator: string[];
  docType: string; // "" | "auftrag" | "project_info"
  dateField: AuftragDateFilterField;
  dateFrom: string;
  dateTo: string;
};

export type AuftragDateFilterField = "datenToAsia" | "datenFromAsia" | "datenabgabe" | "tanggalMulai";

const DATE_FILTER_FIELDS: Array<{ value: AuftragDateFilterField; label: string }> = [
  { value: "datenToAsia", label: "TO BALI" },
  { value: "datenFromAsia", label: "SEND" },
  { value: "datenabgabe", label: "TO CUSTOMER" },
  { value: "tanggalMulai", label: "TANGGAL MULAI" },
];

export const EMPTY_AUFTRAG_FILTERS: AuftragFilterState = {
  bereichsleitung: [],
  format: [],
  coordinator: [],
  docType: "",
  dateField: "datenFromAsia",
  dateFrom: "",
  dateTo: "",
};

export function isAuftragFiltersActive(f: AuftragFilterState): boolean {
  return (
    f.bereichsleitung.length > 0 ||
    f.format.length > 0 ||
    f.coordinator.length > 0 ||
    f.docType !== "" ||
    f.dateFrom !== "" ||
    f.dateTo !== ""
  );
}

// ── Multi-select popover content ─────────────────────────────────────────
function MultiSelectContent({
  label, options, selected, onChange,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.toLowerCase().includes(q));
  }, [options, search]);

  function toggle(opt: string) {
    if (selected.includes(opt)) onChange(selected.filter((s) => s !== opt));
    else onChange([...selected, opt]);
  }

  return (
    <div
      className="w-64 rounded-md shadow-xl py-1.5"
      style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
    >
      <div
        className="px-3 py-1 text-[10px] uppercase tracking-widest opacity-50"
        style={{ borderColor: "var(--border)" }}
      >
        {label}
      </div>
      {options.length > 5 && (
        <div className="px-2 pb-1">
          <input
            type="text"
            placeholder="Cari…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-2 py-1 rounded text-xs border outline-none"
            style={{ background: "var(--bg-subtle)", borderColor: "var(--border)", color: "var(--input-text)" }}
          />
        </div>
      )}
      <div className="max-h-64 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="px-3 py-2 text-xs italic opacity-40">Tidak ada opsi</div>
        ) : (
          filtered.map((opt) => {
            const checked = selected.includes(opt);
            return (
              <label
                key={opt}
                className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer transition-colors"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLLabelElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLLabelElement).style.background = ""; }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(opt)}
                  className="cursor-pointer accent-blue-600"
                />
                <span className={`truncate ${checked ? "font-medium" : "opacity-80"}`}>{opt}</span>
              </label>
            );
          })
        )}
      </div>
      {selected.length > 0 && (
        <>
          <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
          <button
            type="button"
            onClick={() => onChange([])}
            className="w-full text-left px-3 py-1.5 text-[11px] opacity-60 hover:opacity-100 transition-colors"
            style={{ color: "var(--text-secondary)" }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
          >
            Hapus pilihan ({selected.length})
          </button>
        </>
      )}
    </div>
  );
}

// ── DocType selector popover content (single-select) ────────────────────
function DocTypeContent({
  value, onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const options: { value: string; label: string }[] = [
    { value: "",             label: "Semua dokumen" },
    { value: "auftrag",      label: "Auftrag" },
    { value: "project_info", label: "Project Info" },
  ];
  return (
    <div
      className="w-48 rounded-md shadow-xl py-1"
      style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
    >
      <div className="px-3 py-1 text-[10px] uppercase tracking-widest opacity-50" style={{ color: "var(--text-muted)" }}>
        Jenis Dokumen
      </div>
      {options.map((opt) => (
        <button
          key={opt.value || "all"}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`w-full text-left flex items-center gap-2 px-3 py-1.5 text-xs transition-colors ${
            value === opt.value ? "font-medium text-blue-600 dark:text-blue-400" : ""
          }`}
          style={value !== opt.value ? { color: "var(--text-secondary)" } : {}}
          onMouseEnter={e => { if (value !== opt.value) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
          onMouseLeave={e => { if (value !== opt.value) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
        >
          {value === opt.value && <span className="text-blue-600 dark:text-blue-400">✓</span>}
          <span className={value === opt.value ? "" : "ml-3.5"}>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}

// ── Date-range popover content (TO BALI) ─────────────────────────────────
// Port webapp DateRangeContent: draft state, apply saat popover close.
function DateRangeContent({
  field, from, to, onApply, onClear,
}: {
  field: AuftragDateFilterField;
  from: string;
  to: string;
  onApply: (field: AuftragDateFilterField, from: string, to: string) => void;
  onClear: () => void;
}) {
  const [draftField, setDraftField] = useState<AuftragDateFilterField>(field);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);

  return (
    <div
      className="w-72 rounded-md shadow-xl p-3 space-y-3"
      style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
    >
      <div>
        <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>Date Range Filter</div>
        <div className="mt-0.5 text-[10px] opacity-50">Filter project berdasarkan rentang tanggal.</div>
      </div>
      <div className="space-y-1 text-xs">
        <label className="block text-[10px] uppercase tracking-widest opacity-55">Tanggal yang dicek</label>
        <select
          value={draftField}
          onChange={(e) => setDraftField(e.target.value as AuftragDateFilterField)}
          className="w-full rounded border px-2 py-1.5 text-xs outline-none"
          style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: "var(--border)" }}
        >
          {DATE_FILTER_FIELDS.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1 text-xs">
        <label className="block text-[10px] uppercase tracking-widest opacity-55">From</label>
        <input
          type="date"
          value={draftFrom}
          onChange={(e) => setDraftFrom(e.target.value)}
          className="w-full rounded border px-2 py-1.5 outline-none"
          style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: "var(--border)" }}
        />
      </div>
      <div className="space-y-1 text-xs">
        <label className="block text-[10px] uppercase tracking-widest opacity-55">To</label>
        <input
          type="date"
          value={draftTo}
          onChange={(e) => setDraftTo(e.target.value)}
          className="w-full rounded border px-2 py-1.5 outline-none"
          style={{ background: "var(--input-bg)", color: "var(--input-text)", borderColor: "var(--border)" }}
        />
      </div>
      <div className="flex items-center justify-end gap-2 border-t pt-2 text-xs" style={{ borderColor: "var(--border)" }}>
        <button
          type="button"
          onClick={onClear}
          className="rounded px-2.5 py-1.5 opacity-70 transition-opacity hover:opacity-100"
          style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
        >
          Clear
        </button>
        <button
          type="button"
          onClick={() => onApply(draftField, draftFrom, draftTo)}
          className="rounded bg-blue-600 px-3 py-1.5 font-medium text-white transition-colors hover:bg-blue-700"
        >
          Apply
        </button>
      </div>
    </div>
  );
}

// ── Main TableFilters component ──────────────────────────────────────────
type ActivePopover = "bereichsleitung" | "format" | "coordinator" | "docType" | "dateRange" | "add" | null;

export default function TableFilters({
  filters,
  onChange,
  bereichsOptions,
  formatOptions,
  coordinatorOptions,
}: {
  filters: AuftragFilterState;
  onChange: (next: AuftragFilterState) => void;
  bereichsOptions: string[];
  formatOptions: string[];
  coordinatorOptions: string[];
}) {
  const [active, setActive] = useState<ActivePopover>(null);
  const bereichsRef = useRef<HTMLButtonElement>(null);
  const formatRef = useRef<HTMLButtonElement>(null);
  const coordRef = useRef<HTMLButtonElement>(null);
  const docTypeRef = useRef<HTMLButtonElement>(null);
  const dateRangeRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  function update<K extends keyof AuftragFilterState>(key: K, value: AuftragFilterState[K]) {
    onChange({ ...filters, [key]: value });
  }
  function clearAll() {
    onChange(EMPTY_AUFTRAG_FILTERS);
    setActive(null);
  }

  const hasAny = isAuftragFiltersActive(filters);

  // List filter yang BELUM aktif — untuk popover "+ Tambah filter"
  const availableToAdd: Array<{ key: ActivePopover; label: string }> = [];
  if (filters.bereichsleitung.length === 0) availableToAdd.push({ key: "bereichsleitung", label: "Bereichsleitung" });
  if (filters.format.length === 0)          availableToAdd.push({ key: "format",          label: "Format" });
  if (filters.coordinator.length === 0)     availableToAdd.push({ key: "coordinator",     label: "Coordinator" });
  if (filters.docType === "")               availableToAdd.push({ key: "docType",         label: "Jenis Dokumen" });
  if (filters.dateFrom === "" && filters.dateTo === "") availableToAdd.push({ key: "dateRange", label: "Date Range" });

  // Helper render pill — DRY karena semua pill share style
  function pill({
    refAttr, label, valueText, onOpen, onClear,
  }: {
    refAttr: RefObject<HTMLButtonElement | null>;
    label: string;
    valueText: string;
    onOpen: () => void;
    onClear: () => void;
  }) {
    return (
      <button
        ref={refAttr}
        type="button"
        onClick={onOpen}
        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-full bg-blue-500/10 border border-blue-500/40 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 transition-colors"
      >
        <span className="opacity-70">{label}:</span>
        <span className="font-medium max-w-[120px] truncate">{valueText}</span>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => { e.stopPropagation(); onClear(); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onClear(); }
          }}
          className="hover:bg-black/20 rounded-full w-3 h-3 flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer"
          title="Hapus filter"
        >
          ×
        </span>
      </button>
    );
  }

  const DOCTYPE_LABEL: Record<string, string> = {
    auftrag: "Auftrag",
    project_info: "Project Info",
  };
  const dateFieldLabel = DATE_FILTER_FIELDS.find((item) => item.value === filters.dateField)?.label ?? "DATE";

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {/* Pill: Bereichsleitung */}
      {filters.bereichsleitung.length > 0 &&
        pill({
          refAttr: bereichsRef,
          label: "Bereichs",
          valueText:
            filters.bereichsleitung.length === 1
              ? filters.bereichsleitung[0]
              : `${filters.bereichsleitung.length} dipilih`,
          onOpen: () => setActive(active === "bereichsleitung" ? null : "bereichsleitung"),
          onClear: () => update("bereichsleitung", []),
        })}

      {/* Pill: Format */}
      {filters.format.length > 0 &&
        pill({
          refAttr: formatRef,
          label: "Format",
          valueText:
            filters.format.length === 1
              ? filters.format[0]
              : `${filters.format.length} dipilih`,
          onOpen: () => setActive(active === "format" ? null : "format"),
          onClear: () => update("format", []),
        })}

      {/* Pill: Coordinator */}
      {filters.coordinator.length > 0 &&
        pill({
          refAttr: coordRef,
          label: "Coord",
          valueText:
            filters.coordinator.length === 1
              ? filters.coordinator[0]
              : `${filters.coordinator.length} dipilih`,
          onOpen: () => setActive(active === "coordinator" ? null : "coordinator"),
          onClear: () => update("coordinator", []),
        })}

      {/* Pill: DocType */}
      {filters.docType !== "" &&
        pill({
          refAttr: docTypeRef,
          label: "Tipe",
          valueText: DOCTYPE_LABEL[filters.docType] ?? filters.docType,
          onOpen: () => setActive(active === "docType" ? null : "docType"),
          onClear: () => update("docType", ""),
        })}

      {/* Pill: Date range — tampil hanya saat aktif; saat kosong masuk ke
          dropdown "+ Tambah filter" supaya selaras dengan filter lain. */}
      {(filters.dateFrom !== "" || filters.dateTo !== "") &&
        pill({
          refAttr: dateRangeRef,
          label: dateFieldLabel,
          valueText: `${filters.dateFrom || "..."} - ${filters.dateTo || "..."}`,
          onOpen: () => setActive(active === "dateRange" ? null : "dateRange"),
          onClear: () => onChange({ ...filters, dateFrom: "", dateTo: "" }),
        })}

      {/* Tombol Filter — desain selaras dgn tombol sekunder toolbar (Export dsb):
          h-7, rounded-md, border solid, bg card, hover nav-hover-bg, ikon + teks. */}
      {availableToAdd.length > 0 && (
        <button
          ref={addRef}
          type="button"
          onClick={() => setActive(active === "add" ? null : "add")}
          title="Tambah filter"
          className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border bg-[var(--card)] px-3 text-xs font-medium transition-colors hover:bg-[var(--nav-hover-bg)]"
          style={{ borderColor: "var(--border)", color: "var(--text-secondary)" }}
        >
          <FilterIcon />
          <span>Filter</span>
        </button>
      )}

      {/* Clear all */}
      {hasAny && (
        <button
          type="button"
          onClick={clearAll}
          className="text-[10px] opacity-50 hover:opacity-100 hover:underline ml-1"
        >
          Hapus semua filter
        </button>
      )}

      {/* ── Popovers via AnchoredPortal ── */}
      {active === "bereichsleitung" && (
        <AnchoredPortal
          anchorRef={filters.bereichsleitung.length > 0 ? bereichsRef : addRef}
          onClose={() => setActive(null)}
        >
          <MultiSelectContent
            label="Bereichsleitung"
            options={bereichsOptions}
            selected={filters.bereichsleitung}
            onChange={(v) => update("bereichsleitung", v)}
          />
        </AnchoredPortal>
      )}

      {active === "format" && (
        <AnchoredPortal
          anchorRef={filters.format.length > 0 ? formatRef : addRef}
          onClose={() => setActive(null)}
        >
          <MultiSelectContent
            label="Format"
            options={formatOptions}
            selected={filters.format}
            onChange={(v) => update("format", v)}
          />
        </AnchoredPortal>
      )}

      {active === "coordinator" && (
        <AnchoredPortal
          anchorRef={filters.coordinator.length > 0 ? coordRef : addRef}
          onClose={() => setActive(null)}
        >
          <MultiSelectContent
            label="Coordinator"
            options={coordinatorOptions}
            selected={filters.coordinator}
            onChange={(v) => update("coordinator", v)}
          />
        </AnchoredPortal>
      )}

      {active === "docType" && (
        <AnchoredPortal
          anchorRef={filters.docType ? docTypeRef : addRef}
          onClose={() => setActive(null)}
        >
          <DocTypeContent
            value={filters.docType}
            onChange={(v) => { update("docType", v); setActive(null); }}
          />
        </AnchoredPortal>
      )}

      {active === "dateRange" && (
        <AnchoredPortal
          anchorRef={(filters.dateFrom !== "" || filters.dateTo !== "") ? dateRangeRef : addRef}
          onClose={() => setActive(null)}
        >
          <DateRangeContent
            field={filters.dateField}
            from={filters.dateFrom}
            to={filters.dateTo}
            onApply={(field, from, to) => {
              onChange({ ...filters, dateField: field, dateFrom: from, dateTo: to });
              setActive(null);
            }}
            onClear={() => {
              onChange({ ...filters, dateFrom: "", dateTo: "" });
              setActive(null);
            }}
          />
        </AnchoredPortal>
      )}

      {active === "add" && (
        <AnchoredPortal anchorRef={addRef} onClose={() => setActive(null)}>
          <div
            className="w-48 rounded-md shadow-xl py-1"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
          >
            <div className="px-3 py-1 text-[10px] uppercase tracking-widest opacity-50" style={{ color: "var(--text-muted)" }}>
              Tambah filter
            </div>
            {availableToAdd.map((opt) => (
              <button
                key={String(opt.key)}
                type="button"
                onClick={() => setActive(opt.key)}
                className="w-full text-left px-3 py-1.5 text-xs transition-colors"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </AnchoredPortal>
      )}
    </div>
  );
}
