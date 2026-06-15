"use client";

/**
 * Multi-select picker untuk Koordinator — port dari webapp MultiStaffPicker.
 * Adaptasi ke staff_plan: data dari /api/employees (Employee.name + position),
 * disimpan ke field `coordinator` sebagai string comma-separated supaya
 * kompatibel dengan schema existing tanpa migrasi.
 *
 * Karakteristik:
 *   - Staff dengan position mengandung "koordinator"/"coordinator"
 *     ditampilkan PALING ATAS, sisanya di bawah. Di tiap grup: alfabet by name.
 *   - Label position untuk koordinator di-aksentuasi (warna accent + tebal).
 *   - Dropdown render lewat AnchoredPortal → tidak ter-clip ancestor `overflow`.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import AnchoredPortal from "./AnchoredPortal";

type Employee = { name: string; position: string };

function isKoordinator(position: string | null | undefined): boolean {
  return /koordinator|coordinator/i.test(position ?? "");
}

function parseSelected(value: string): string[] {
  if (!value || value === "-") return [];
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function serialize(names: string[]): string {
  return names.length === 0 ? "-" : names.join(", ");
}

export default function MultiStaffPicker({
  value, onChange, disabled, placeholder = "Pilih koordinator…", className,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [staff, setStaff] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/employees")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Employee[] | { employees?: Employee[] }) => {
        if (cancelled) return;
        // Defensif: handle array langsung atau { employees: [...] }.
        const arr = Array.isArray(rows) ? rows : Array.isArray(rows?.employees) ? rows.employees : [];
        setStaff(arr.filter((e): e is Employee => !!e?.name));
      })
      .catch(() => { /* biarkan kosong */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const selected = parseSelected(value);
  const selectedSet = new Set(selected.map((s) => s.toLowerCase()));

  function toggle(name: string) {
    const key = name.toLowerCase();
    const next = selectedSet.has(key)
      ? selected.filter((s) => s.toLowerCase() !== key)
      : [...selected, name];
    onChange(serialize(next));
  }

  function remove(name: string) {
    onChange(serialize(selected.filter((s) => s !== name)));
  }

  // Urutan tampil: KOORDINATOR di atas, lalu sisanya. Di tiap grup, alfabet by name.
  const sortedStaff = useMemo(() => {
    return [...staff].sort((a, b) => {
      const ak = isKoordinator(a.position) ? 0 : 1;
      const bk = isKoordinator(b.position) ? 0 : 1;
      if (ak !== bk) return ak - bk;
      return a.name.localeCompare(b.name, "id");
    });
  }, [staff]);

  const ql = search.trim().toLowerCase();
  const filtered = ql
    ? sortedStaff.filter(
        (s) =>
          s.name.toLowerCase().includes(ql) ||
          (s.position ?? "").toLowerCase().includes(ql)
      )
    : sortedStaff;

  // Nama yang dipilih tapi tidak (lagi) ada di master — tetap render sebagai
  // chip oranye supaya tidak hilang diam-diam.
  const staffNames = new Set(staff.map((s) => s.name.toLowerCase()));
  const orphanSelected = selected.filter((s) => !staffNames.has(s.toLowerCase()));

  return (
    <div ref={wrapRef} className={`relative ${className ?? ""}`}>
      {/* Chips + opener */}
      <div
        onClick={() => !disabled && setOpen((v) => !v)}
        className={[
          "min-h-[28px] flex flex-wrap gap-1 items-center px-2 py-1 rounded text-xs",
          "border border-[var(--border)]",
          disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:border-zinc-400 dark:hover:border-zinc-500",
        ].join(" ")}
        style={{ background: "var(--input-bg)", color: "var(--input-text)" }}
      >
        {selected.length === 0 ? (
          <span className="opacity-40">{placeholder}</span>
        ) : (
          selected.map((name) => {
            const isOrphan = !staffNames.has(name.toLowerCase());
            return (
              <span
                key={name}
                title={isOrphan ? "Nama ini tidak ada di Data Employees" : name}
                className={[
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px]",
                  isOrphan
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                    : "bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30",
                ].join(" ")}
              >
                {name}
                {!disabled && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); remove(name); }}
                    className="hover:text-white opacity-70 hover:opacity-100"
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })
        )}
      </div>

      {/* Dropdown via AnchoredPortal — tidak ter-clip oleh parent overflow. */}
      {open && !disabled && (
        <AnchoredPortal anchorRef={wrapRef} onClose={() => setOpen(false)}>
          <div className="max-h-64 overflow-hidden rounded shadow-xl flex flex-col min-w-[260px]"
            style={{ border: "1px solid var(--border)", background: "var(--bg-elevated)" }}>
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama / jabatan…"
              className="w-full px-2 py-1.5 text-xs border-b border-[var(--border)] outline-none shrink-0"
              style={{ background: "var(--bg-subtle)", color: "var(--input-text)" }}
            />
            <div className="overflow-y-auto flex-1">
              {loading ? (
                <div className="px-2 py-2 text-xs opacity-60">Memuat staff…</div>
              ) : filtered.length === 0 ? (
                <div className="px-2 py-2 text-xs opacity-60">
                  Tidak ada match.{" "}
                  <a href="/employees" className="underline">Kelola employees →</a>
                </div>
              ) : (
                filtered.map((s) => {
                  const checked = selectedSet.has(s.name.toLowerCase());
                  return (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => toggle(s.name)}
                      className={[
                        "w-full px-2 py-1 text-left text-xs flex items-center gap-2 transition-colors",
                        checked ? "bg-blue-500/10" : "",
                      ].join(" ")}
                      onMouseEnter={e => { if (!checked) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                      onMouseLeave={e => { if (!checked) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                    >
                      <span className="w-3 text-blue-600 dark:text-blue-400 shrink-0">{checked ? "✓" : ""}</span>
                      <span className="font-medium">{s.name}</span>
                      {s.position && (
                        <span
                          className={
                            isKoordinator(s.position)
                              ? "text-blue-600 dark:text-blue-400 font-medium"
                              : "opacity-50"
                          }
                        >
                          — {s.position}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            {orphanSelected.length > 0 && (
              <div className="px-2 py-1.5 text-[10px] text-amber-700 dark:text-amber-300/80 border-t border-[var(--border)] shrink-0">
                {orphanSelected.length} koordinator dipilih tidak ada di Data Employees (chip oranye).
              </div>
            )}
          </div>
        </AnchoredPortal>
      )}
    </div>
  );
}
