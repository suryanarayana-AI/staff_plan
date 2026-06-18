"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import type { Auftrag } from "@/types";

// CommandPalette port 100% dari webapp/web/src/components/CommandPalette.tsx.
// Adapted ke Auftraege scope (single page) + nama field staff_plan.
//
// Layout:
//   • Backdrop bg-black/60 + blur
//   • Panel center-x, top-[15vh], max-w-xl, rounded card
//   • Header: 🔍 + search input + kbd Esc
//   • Results list: scrollable, max-h-[60vh]
//     - "Aksi" section (top): static actions (nav links + tab switch + new)
//     - "Auftrag" section: filtered list dengan rowColor dot + projectNo + name + status pill
//   • Footer: kbd hints + result counter
//   • Ranking: exact match (100) > prefix (50) > substring (20)
//   • Loading state: "Memuat…" sebelum data tersedia

type Action = {
  id: string;
  label: string;
  hint: string;
  icon: string;
  href?: string;       // For nav link
  onRun?: () => void;  // For local action (set tab, create new)
};

// Skip placeholder "-"/"" supaya UI tidak tampilkan "LOD -" yang tidak berguna.
function hasValue(s: string | null | undefined): boolean {
  if (!s) return false;
  const t = s.trim();
  return t !== "" && t !== "-";
}

const STATUS_LABEL: Record<string, string> = {
  AUFTRAG:          "Auftrag",
  PROJECT_INFO:     "Project Info",
  READY:            "Ready",
  ON_PROCESS:       "On Process",
  NILAI_STAFF:      "Nilai Staff",
  SELESAI:          "Selesai",
};

const STATUS_COLOR: Record<string, string> = {
  AUFTRAG:          "#60a5fa",
  PROJECT_INFO:     "#818cf8",
  READY:            "#fbbf24",
  ON_PROCESS:       "#a78bfa",
  NILAI_STAFF:      "#f472b6",
  SELESAI:          "#34d399",
};

type Props = {
  auftraege: Auftrag[];
  onClose: () => void;
  onNavigate: (path: string) => void;
  onSetTab: (key: string) => void;
  onSelectAuftrag: (id: string) => void;
};

export default function CommandPalette({
  auftraege, onClose, onNavigate, onSetTab, onSelectAuftrag,
}: Props) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Focus input on mount + Esc handler
  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  // ── Static actions (port webapp pattern, adapted untuk Auftraege scope) ─
  const ACTIONS: Action[] = useMemo(() => [
    { id: "tab-auftrag",  label: "Tab: Auftrag",             hint: "tab",              icon: "▤",  onRun: () => onSetTab("AUFTRAG") },
    { id: "tab-pi",       label: "Tab: Project Info",        hint: "tab",              icon: "▤",  onRun: () => onSetTab("PROJECT_INFO") },
    { id: "tab-ready",    label: "Tab: Ready",               hint: "tab",              icon: "▤",  onRun: () => onSetTab("READY") },
    { id: "tab-process",  label: "Tab: On Process",          hint: "tab",              icon: "▤",  onRun: () => onSetTab("ON_PROCESS") },
    { id: "tab-staff",    label: "Tab: Nilai Staff",         hint: "tab",              icon: "▤",  onRun: () => onSetTab("NILAI_STAFF") },
    { id: "tab-selesai",  label: "Tab: Selesai",             hint: "tab",              icon: "▤",  onRun: () => onSetTab("SELESAI") },
    { id: "go-planning",  label: "Planning",                 hint: "/planning",        icon: "🏠", href: "/planning" },
    { id: "go-employees", label: "Data Employees",           hint: "/employees",       icon: "👥", href: "/employees" },
    { id: "go-projects",  label: "Projects",                 hint: "/projects",        icon: "📁", href: "/projects" },
    { id: "go-specs",     label: "Specs",                    hint: "/specifications",  icon: "📋", href: "/specifications" },
    { id: "go-recommend", label: "Recommend",                hint: "/recommend",       icon: "✨", href: "/recommend" },
  ], [onSetTab]);

  // ── Filter & ranking (port webapp scoring algoritma) ──
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Default state: tampilkan semua actions + auftraege terbaru (top 12)
      return {
        actions: ACTIONS,
        auftraege: auftraege.slice(0, 12),
      };
    }
    // Actions: substring match di label atau hint
    const actions = ACTIONS.filter(
      (a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q)
    );
    // Auftraege: scoring exact > prefix > substring, di 4 field:
    //   - primary (auftragNr, projektname)  → exact 100 / prefix 50 / substring 20
    //   - secondary (lod, coordinator)      → exact 80  / prefix 40 / substring 15
    // Primary outrank secondary di tingkat match yang sama. Skip nilai "-"/"".
    function scoreField(value: string, exact: number, prefix: number, substr: number): number {
      const v = (value || "").toLowerCase();
      if (!v || v === "-") return 0;
      if (v === q) return exact;
      if (v.startsWith(q)) return prefix;
      if (v.includes(q)) return substr;
      return 0;
    }
    type Scored = { a: Auftrag; score: number };
    const scored: Scored[] = [];
    for (const a of auftraege) {
      const score = Math.max(
        scoreField(a.auftragNr, 100, 50, 20),
        scoreField(a.projektname, 100, 50, 20),
        scoreField(a.lod, 80, 40, 15),
        scoreField(a.coordinator, 80, 40, 15),
      );
      if (score > 0) scored.push({ a, score });
    }
    scored.sort((x, y) => y.score - x.score);
    return { actions, auftraege: scored.slice(0, 20).map((s) => s.a) };
  }, [query, auftraege, ACTIONS]);

  // Flat list untuk keyboard navigation
  const flat = useMemo(
    () => [
      ...filtered.actions.map((a) => ({ type: "action" as const, value: a })),
      ...filtered.auftraege.map((a) => ({ type: "auftrag" as const, value: a })),
    ],
    [filtered]
  );

  // Auto-scroll active item into view
  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  // Reset pilihan saat query berubah + clamp saat hasil mengecil — dilakukan
  // SAAT RENDER (pola resmi React "adjusting state when a prop changes"), bukan
  // di useEffect, agar tidak memicu cascading render (lint set-state-in-effect).
  // setActiveIdx dengan nilai sama akan di-bail-out React → aman dari loop.
  const [prevQuery, setPrevQuery] = useState(query);
  if (query !== prevQuery) {
    setPrevQuery(query);
    setActiveIdx(0);
  } else if (activeIdx >= flat.length) {
    setActiveIdx(Math.max(0, flat.length - 1));
  }

  const handleSelect = useCallback((idx: number) => {
    const item = flat[idx];
    if (!item) return;
    if (item.type === "action") {
      if (item.value.href) {
        onNavigate(item.value.href);
      } else if (item.value.onRun) {
        item.value.onRun();
      }
    } else {
      onSelectAuftrag(item.value.id);
    }
    onClose();
  }, [flat, onClose, onNavigate, onSelectAuftrag]);

  function handleInputKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleSelect(activeIdx);
    } else if (e.key === "Escape") {
      onClose();
    }
  }

  return (
    <>
      {/* Backdrop — standar website staff_plan: bg-black/50 + blur (selaras
          dengan modal Planning & dialog lain), bukan /60 webapp. */}
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Palette — centered horizontally, top-anchored */}
      <div
        className="fixed top-[15vh] left-1/2 -translate-x-1/2 z-50 w-full max-w-xl px-4"
        role="dialog"
        aria-label="Command palette"
      >
        <div
          className="rounded-2xl shadow-2xl overflow-hidden"
          style={{ background: "var(--card)", border: "1px solid var(--border)" }}
        >
          {/* Search input */}
          <div className="flex items-center gap-2 px-4 py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <svg className="h-4 w-4 shrink-0 opacity-50" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActiveIdx(0); }}
              onKeyDown={handleInputKey}
              placeholder="Cari Auftrag (No, Nama, LOD, Koordinator), atau aksi…"
              className="flex-1 bg-transparent outline-none text-sm placeholder:opacity-40"
            />
            <kbd
              className="text-[10px] px-1.5 py-0.5 rounded border opacity-60"
              style={{ background: "var(--background)", borderColor: "var(--border)" }}
            >
              Esc
            </kbd>
          </div>

          {/* Results */}
          <div ref={listRef} className="max-h-[60vh] overflow-y-auto py-1">
            {flat.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs opacity-50">
                Tidak ada hasil untuk &quot;{query}&quot;
              </div>
            ) : (
              <>
                {/* Actions section */}
                {filtered.actions.length > 0 && (
                  <>
                    <div className="px-4 py-1 text-[10px] uppercase tracking-widest opacity-40">
                      Aksi
                    </div>
                    {filtered.actions.map((a, i) => {
                      const idx = i;
                      const active = idx === activeIdx;
                      return (
                        <button
                          key={a.id}
                          data-idx={idx}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => handleSelect(idx)}
                          className={`w-full text-left flex items-center gap-3 px-4 py-2 text-sm transition-colors ${
                            active ? "bg-blue-500/15" : "hover:bg-[var(--nav-hover-bg)]"
                          }`}
                        >
                          <span className="w-5 text-center opacity-70" aria-hidden>{a.icon}</span>
                          <span className="flex-1 truncate">{a.label}</span>
                          <span className="text-[10px] font-mono opacity-40">{a.hint}</span>
                        </button>
                      );
                    })}
                  </>
                )}

                {/* Auftrag section */}
                {filtered.auftraege.length > 0 && (
                  <>
                    <div className="px-4 py-1 mt-1 text-[10px] uppercase tracking-widest opacity-40">
                      Auftrag {!query.trim() && <span className="opacity-50">(terbaru)</span>}
                    </div>
                    {filtered.auftraege.map((a, i) => {
                      const idx = filtered.actions.length + i;
                      const active = idx === activeIdx;
                      const color = STATUS_COLOR[a.status] ?? "#888";
                      return (
                        <button
                          key={a.id}
                          data-idx={idx}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => handleSelect(idx)}
                          className={`w-full text-left flex items-center gap-3 px-4 py-2 text-sm transition-colors ${
                            active ? "bg-blue-500/15" : "hover:bg-[var(--nav-hover-bg)]"
                          }`}
                        >
                          {/* Row color dot — visual identity per auftrag */}
                          <span
                            className="w-2 h-2 rounded-full shrink-0 border"
                            style={{
                              background: a.rowColor ?? "transparent",
                              borderColor: a.rowColor ? "rgba(0,0,0,0.4)" : "var(--border)",
                            }}
                            aria-hidden
                          />
                          {/* Auftrag number */}
                          <span className="font-mono text-xs opacity-80 w-20 shrink-0 truncate">
                            {a.auftragNr}
                          </span>
                          {/* Name + sub-meta (LOD, Koordinator) — stacked, hemat ruang */}
                          <span className="flex-1 min-w-0 flex flex-col items-start">
                            <span className="w-full truncate">{a.projektname || <span className="opacity-40 italic">— tanpa nama —</span>}</span>
                            {(hasValue(a.lod) || hasValue(a.coordinator)) && (
                              <span className="text-[10px] opacity-50 truncate w-full flex items-center gap-2">
                                {hasValue(a.lod) && (
                                  <span><span className="opacity-60">LOD</span> <span className="font-mono">{a.lod}</span></span>
                                )}
                                {hasValue(a.coordinator) && (
                                  <span><span className="opacity-60">Koor</span> {a.coordinator}</span>
                                )}
                              </span>
                            )}
                          </span>
                          {/* Status pill — color-coded sesuai status */}
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full border whitespace-nowrap shrink-0 flex items-center gap-1"
                            style={{
                              borderColor: color + "40",
                              background: color + "15",
                              color,
                            }}
                          >
                            <span className="w-1 h-1 rounded-full" style={{ background: color }} />
                            {STATUS_LABEL[a.status] ?? a.status}
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}
              </>
            )}
          </div>

          {/* Footer — kbd hints + counter */}
          <div className="px-4 py-2 border-t flex items-center gap-3 text-[10px] opacity-50" style={{ borderColor: "var(--border)" }}>
            <span>
              <kbd className="px-1 rounded border" style={{ background: "var(--background)", borderColor: "var(--border)" }}>↑</kbd>{" "}
              <kbd className="px-1 rounded border" style={{ background: "var(--background)", borderColor: "var(--border)" }}>↓</kbd>{" "}
              navigate
            </span>
            <span>
              <kbd className="px-1 rounded border" style={{ background: "var(--background)", borderColor: "var(--border)" }}>↵</kbd>{" "}
              pilih
            </span>
            <span>
              <kbd className="px-1 rounded border" style={{ background: "var(--background)", borderColor: "var(--border)" }}>Esc</kbd>{" "}
              tutup
            </span>
            <span className="ml-auto font-mono">
              {flat.length} {flat.length === 1 ? "hasil" : "hasil"}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
