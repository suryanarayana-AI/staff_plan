"use client";

import { useEffect, useRef, useState } from "react";
import AnchoredPortal from "./AnchoredPortal";

// ComboboxInput port 100% dari webapp/web/src/components/ComboboxInput.tsx.
//
// Editable combobox — text input + dropdown opsi preset.
// UX:
//   • User bisa ketik manual (free text)
//   • Klik chevron (▾) atau focus input → buka dropdown
//   • Klik opsi → isi input dengan nilai itu
//   • Esc / klik luar → tutup dropdown
//
// Filter logic: kalau value sudah match opsi persis (artinya user sudah
// pilih sebelumnya), tampilkan semua opsi — supaya user bisa ganti tanpa
// hapus text dulu. Lainnya: filter dengan substring search.

export default function ComboboxInput({
  value,
  options,
  onChange,
  placeholder,
  className,
  style,
}: {
  value: string;
  options: readonly string[];
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  /** Inline style untuk input — dipakai call site untuk theming (CSS vars). */
  style?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = value.trim().toLowerCase();
  const exactMatch = query.length > 0 && options.some((o) => o.toLowerCase() === query);
  const filtered = query && !exactMatch
    ? options.filter((o) => o.toLowerCase().includes(query))
    : options;

  // Escape to close dropdown
  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open]);

  return (
    <>
      <div ref={wrapperRef} className="relative inline-flex w-full">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !open) setOpen(true);
          }}
          placeholder={placeholder}
          className={[
            "flex-1 min-w-0 pr-7",
            className ?? "",
          ].join(" ")}
          style={style}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setOpen((v) => !v);
            inputRef.current?.focus();
          }}
          title={open ? "Tutup pilihan" : "Lihat pilihan"}
          aria-label="Toggle dropdown"
          className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-xs opacity-50 hover:opacity-100 transition-opacity"
        >
          ▾
        </button>
      </div>

      {open && (
        <AnchoredPortal anchorRef={wrapperRef} onClose={() => setOpen(false)}>
          <div
            className="rounded-md shadow-xl py-1 min-w-[260px] max-w-[420px] max-h-[280px] overflow-y-auto"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
          >
            <div
              className="px-3 py-1.5 text-[10px] uppercase tracking-widest opacity-50 border-b mb-1"
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
            >
              Pilih atau ketik manual di input
            </div>
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs opacity-60 italic" style={{ color: "var(--text-muted)" }}>
                Tidak ada opsi yang cocok dengan &quot;{value}&quot;. Tekan Enter untuk pakai sebagai input manual.
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt === value;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      onChange(opt);
                      setOpen(false);
                      inputRef.current?.blur();
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs transition-colors flex items-center gap-2 ${
                      isSelected ? "bg-blue-500/10 text-blue-700 dark:text-blue-300" : ""
                    }`}
                    style={!isSelected ? { color: "var(--text-secondary)" } : {}}
                    onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                    onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                  >
                    <span className="w-3 text-blue-600 dark:text-blue-400 shrink-0">
                      {isSelected ? "✓" : ""}
                    </span>
                    <span className="flex-1">{opt}</span>
                  </button>
                );
              })
            )}
          </div>
        </AnchoredPortal>
      )}
    </>
  );
}
