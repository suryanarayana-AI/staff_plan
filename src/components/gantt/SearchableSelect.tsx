"use client";

import { useEffect, useMemo, useRef, useState } from "react";

// Single-select dropdown dengan search box — pengganti <select> native supaya
// filter "All Employees" / "All Projects" di GanttToolbar bisa diketik/dicari.
// Gaya selaras dgn menu toolbar lain: trigger h-7, panel var(--bg-elevated),
// item dengan tanda ✓, state aktif border biru.

export type SearchableOption = { value: string; label: string };

export default function SearchableSelect({
  value,
  onChange,
  placeholder,
  options,
  searchPlaceholder = "Cari…",
}: {
  value: string;
  onChange: (value: string) => void;
  /** Label saat tidak ada pilihan (mis. "All Employees") — juga jadi opsi reset. */
  placeholder: string;
  options: SearchableOption[];
  searchPlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedLabel = useMemo(
    () => options.find((o) => o.value === value)?.label ?? "",
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  // Tutup saat klik luar / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Fokus search box saat dropdown dibuka.
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  function select(next: string) {
    onChange(next);
    setOpen(false);
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => {
            const next = !o;
            if (next) setQuery("");
            return next;
          });
        }}
        title={value ? selectedLabel : placeholder}
        className="flex h-7 min-w-[130px] max-w-[200px] items-center gap-1.5 rounded-md pl-2.5 pr-1.5 text-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-colors"
        style={value
          ? { border: "1px solid #93c5fd", background: "var(--nav-active-bg)", color: "var(--nav-active-text)", fontWeight: 500 }
          : { border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }
        }
      >
        <span className="truncate">{value ? selectedLabel : placeholder}</span>
        <svg
          className={`ml-auto h-3 w-3 flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          style={{ color: value ? "#3b82f6" : "var(--text-muted)" }}
          fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </button>

      {open && (
        <div
          className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-xl py-1.5 shadow-lg"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
        >
          <div className="px-2 pb-1.5">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filtered.length > 0) { e.preventDefault(); select(filtered[0].value); }
              }}
              placeholder={searchPlaceholder}
              className="w-full rounded-md px-2 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500/20"
              style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)", color: "var(--input-text)" }}
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {/* Opsi reset = placeholder (mis. "All Employees") */}
            <button
              type="button"
              onClick={() => select("")}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors"
              style={{ color: "var(--text-secondary)" }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
            >
              <span className="w-3.5 flex-shrink-0 text-blue-600 dark:text-blue-400">{value === "" ? "✓" : ""}</span>
              <span className={value === "" ? "font-medium" : "opacity-70"}>{placeholder}</span>
            </button>

            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs italic" style={{ color: "var(--text-muted)" }}>
                Tidak ada hasil
              </div>
            ) : (
              filtered.map((o) => {
                const isSel = o.value === value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => select(o.value)}
                    title={o.label}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors"
                    style={isSel ? { color: "var(--text-primary)" } : { color: "var(--text-secondary)" }}
                    onMouseEnter={(e) => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                    onMouseLeave={(e) => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                  >
                    <span className="w-3.5 flex-shrink-0 text-blue-600 dark:text-blue-400">{isSel ? "✓" : ""}</span>
                    <span className={`truncate ${isSel ? "font-medium" : ""}`}>{o.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
