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

const HISTORY_PREFIX = "staff_plan_combobox_history:";

function normalizeOption(value: string): string {
  return value.trim();
}

function uniqueOptions(...groups: readonly string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of groups) {
    for (const raw of group) {
      const value = normalizeOption(raw);
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(value);
    }
  }
  return out;
}

function readHistoryOptions(storageKey: string, limit: number): string[] {
  if (!storageKey || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? uniqueOptions(parsed).slice(0, limit) : [];
  } catch {
    return [];
  }
}

function defaultHistoryKey(options: readonly string[], placeholder?: string): string {
  const fromOptions = uniqueOptions([...options]).join("|");
  if (fromOptions) return `options:${fromOptions}`;
  return `placeholder:${placeholder ?? "default"}`;
}

export default function ComboboxInput({
  value,
  options,
  onChange,
  placeholder,
  className,
  style,
  historyKey,
  historyLimit = 12,
}: {
  value: string;
  options: readonly string[];
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  /** Inline style untuk input — dipakai call site untuk theming (CSS vars). */
  style?: React.CSSProperties;
  /** Optional: simpan input manual sebagai riwayat dropdown per field. */
  historyKey?: string;
  historyLimit?: number;
}) {
  const resolvedHistoryKey = historyKey ?? defaultHistoryKey(options, placeholder);
  const storageKey = `${HISTORY_PREFIX}${resolvedHistoryKey}`;
  const [open, setOpen] = useState(false);
  const [historyOptions, setHistoryOptions] = useState<string[]>(() =>
    readHistoryOptions(storageKey, historyLimit)
  );
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlurCommitRef = useRef(false);

  const allOptions = uniqueOptions(historyOptions, [...options]);
  const query = value.trim().toLowerCase();
  const exactMatch = query.length > 0 && allOptions.some((o) => o.toLowerCase() === query);
  const filtered = query && !exactMatch
    ? allOptions.filter((o) => o.toLowerCase().includes(query))
    : allOptions;

  function rememberCurrentValue() {
    if (!storageKey || typeof window === "undefined") return;
    const nextValue = normalizeOption(value);
    if (!nextValue) return;
    if (options.some((o) => o.toLowerCase() === nextValue.toLowerCase())) return;

    setHistoryOptions((prev) => {
      const next = uniqueOptions([nextValue], prev).slice(0, historyLimit);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // localStorage can be unavailable; dropdown still works with presets.
      }
      return next;
    });
  }

  function forgetHistoryValue(option: string) {
    if (!storageKey || typeof window === "undefined") return;
    const optionKey = option.toLowerCase();
    setHistoryOptions((prev) => {
      const next = prev.filter((item) => item.toLowerCase() !== optionKey);
      try {
        if (next.length === 0) window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // localStorage can be unavailable; deletion still updates this session.
      }
      return next;
    });
  }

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
            if (e.key === "Enter") {
              rememberCurrentValue();
              setOpen(false);
            }
          }}
          onBlur={() => {
            window.setTimeout(() => {
              if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false;
                return;
              }
              rememberCurrentValue();
            }, 0);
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
                const isHistory = historyOptions.some((item) => item.toLowerCase() === opt.toLowerCase());
                return (
                  <div
                    key={opt}
                    onMouseDown={() => {
                      skipBlurCommitRef.current = true;
                    }}
                    className={`flex items-center text-xs transition-colors ${
                      isSelected ? "bg-blue-500/10 text-blue-700 dark:text-blue-300" : ""
                    }`}
                    style={!isSelected ? { color: "var(--text-secondary)" } : {}}
                    onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLDivElement).style.background = "var(--nav-hover-bg)"; }}
                    onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLDivElement).style.background = ""; }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChange(opt);
                        setOpen(false);
                        inputRef.current?.blur();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left"
                    >
                      <span className="w-3 text-blue-600 dark:text-blue-400 shrink-0">
                        {isSelected ? "✓" : ""}
                      </span>
                      <span className="flex-1 truncate">{opt}</span>
                    </button>
                    {isHistory && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          forgetHistoryValue(opt);
                          inputRef.current?.focus();
                        }}
                        title={`Hapus "${opt}" dari riwayat`}
                        aria-label={`Hapus ${opt} dari riwayat`}
                        className="mr-2 flex h-5 w-5 shrink-0 items-center justify-center rounded text-sm opacity-45 transition-opacity hover:opacity-100 hover:bg-red-500/15 hover:text-red-600"
                      >
                        x
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </AnchoredPortal>
      )}
    </>
  );
}
