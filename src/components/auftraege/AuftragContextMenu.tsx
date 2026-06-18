"use client";

import { useEffect, useRef, useState } from "react";

// ContextMenu port 100% dari webapp/web/src/components/ProjectTable.tsx (komponen
// ContextMenu di-extract jadi standalone). Adapted ke Auftrag dengan field names
// staff_plan (auftragNr, projektname, status mapping).
//
// Pattern:
//   • Header rich card untuk single-row (Project label + auftragNr + name + status pill)
//   • Header simple "N baris dipilih" untuk multi-row
//   • Edit (only single)
//   • Copy untuk Excel (with count suffix saat multi)
//   • Pindahkan ke <Status> dengan status dot + "default" badge untuk NEXT_STATUS
//   • Hapus dengan trash icon + count suffix (red text + bg-red-500/10 hover)
//   • Viewport clamping: auto-adjust kalau menu keluar layar

export type ContextMenuState = {
  x: number;
  y: number;
  clickedId: string;
  targetIds: string[];
  clickedInfo?: {
    auftragNr: string;
    name: string;
    status: string;
  };
};

const STATUS_LABEL: Record<string, string> = {
  AUFTRAG:          "Auftrag",
  PROJECT_INFO:     "Project Info",
  READY:            "Project Ready",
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

// Workflow default — next status sequential. Dari AUFTRAG default-nya masuk
// Project Info, tapi menu tetap menyediakan semua destinasi lanjutan.
const NEXT_STATUS: Record<string, string | undefined> = {
  AUFTRAG:      "PROJECT_INFO",
  PROJECT_INFO: "READY",
  READY:        "ON_PROCESS",
  ON_PROCESS:   "NILAI_STAFF",
  NILAI_STAFF:  "SELESAI",
};

// Workflow status — daftar status yang valid sebagai destinasi.
// AUFTRAG tidak menjadi destinasi karena workflow hanya maju ke proses berikutnya.
const WORKFLOW_STATUSES = ["PROJECT_INFO", "READY", "ON_PROCESS", "NILAI_STAFF", "SELESAI"];

// Rule pindah status:
// - Tidak boleh pindah ke status yang sama.
// - Tidak boleh pindah balik ke AUFTRAG.
// - Dari AUFTRAG boleh pindah ke PROJECT_INFO, READY, ON_PROCESS, NILAI_STAFF, SELESAI.
function canTransition(from: string, to: string): boolean {
  if (from === to) return false;
  if (to === "AUFTRAG") return false;
  return true;
}

type Props = {
  menu: ContextMenuState;
  currentStatus: string;
  onMove: (ids: string[], target: string) => void;
  onEdit: (id: string) => void;
  onCopyExcel: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
  /** Buka panel Team Staffing & Column Distribution untuk satu project. Hanya
   *  tersedia single-row pada status Planning (READY / On Process). */
  onPlanStaffing?: (id: string, info: { auftragNr: string; name: string }) => void;
  onClose: () => void;
};

// Status yang berada di tahap Planning — di sinilah staffing & distribusi kolom
// relevan (project sudah / akan masuk Gantt Planning).
const STAFFING_STATUSES = new Set(["READY", "ON_PROCESS"]);

export default function AuftragContextMenu({
  menu, currentStatus, onMove, onEdit, onCopyExcel, onDelete, onPlanStaffing, onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const isMulti = menu.targetIds.length > 1;

  // Tutup saat klik di luar atau Escape
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  // Viewport clamping — port webapp logic. Pasang pos awal lalu adjust kalau
  // menu keluar layar setelah render.
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });
  useEffect(() => {
    if (!ref.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setPos({
        x: menu.x + rect.width  > vw ? menu.x - rect.width  : menu.x,
        y: menu.y + rect.height > vh ? menu.y - rect.height : menu.y,
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [menu.x, menu.y]);

  const destinations = WORKFLOW_STATUSES.filter((s) => canTransition(currentStatus, s));
  const nextDefault = currentStatus === "AUFTRAG" ? "PROJECT_INFO" : NEXT_STATUS[currentStatus];

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 min-w-[220px] rounded-lg shadow-xl py-1 text-xs"
      style={{
        left: pos.x,
        top: pos.y,
        background: "var(--card)",
        border: "1px solid var(--border)",
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Header: info project (single) atau jumlah baris (multi) */}
      {isMulti ? (
        <div
          className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-widest opacity-40 select-none border-b mb-1"
          style={{ borderColor: "var(--border)" }}
        >
          {menu.targetIds.length} baris dipilih
        </div>
      ) : (
        <div
          className="px-3 py-2 select-none border-b mb-1 max-w-[280px]"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="text-[10px] uppercase tracking-widest opacity-40 mb-0.5">
            Auftrag
          </div>
          <div className="font-mono text-xs opacity-80 truncate">
            {menu.clickedInfo?.auftragNr || "-"}
          </div>
          <div
            className="text-xs font-medium truncate"
            title={menu.clickedInfo?.name}
          >
            {menu.clickedInfo?.name || "-"}
          </div>
          {menu.clickedInfo?.status && (
            <div className="flex items-center gap-1.5 mt-1 text-[10px] opacity-60">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: STATUS_COLOR[menu.clickedInfo.status] }}
              />
              {STATUS_LABEL[menu.clickedInfo.status] ?? menu.clickedInfo.status}
            </div>
          )}
        </div>
      )}

      {/* Edit — hanya saat single-row */}
      {!isMulti && (
        <button
          onClick={() => { onEdit(menu.clickedId); onClose(); }}
          className="w-full text-left flex items-center gap-2.5 px-3 py-1.5 hover:bg-[var(--nav-hover-bg)] transition-colors"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="shrink-0 opacity-70">
            <path d="M8.5 1.5l2 2L4 10H2v-2L8.5 1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Edit project
        </button>
      )}

      {/* Plan Tim & Distribusi Kolom — single-row, hanya tahap Planning.
          Entry-point per-project (mengganti dropdown global di toolbar Planning)
          → skala berapa pun project ditangani oleh tabel Aufträge ini. */}
      {!isMulti && onPlanStaffing && STAFFING_STATUSES.has(currentStatus) && (
        <button
          onClick={() => {
            onPlanStaffing(menu.clickedId, {
              auftragNr: menu.clickedInfo?.auftragNr ?? "",
              name: menu.clickedInfo?.name ?? "",
            });
            onClose();
          }}
          title="Rencanakan tim & distribusi kolom untuk project ini"
          className="w-full text-left flex items-center gap-2.5 px-3 py-1.5 font-medium text-blue-600 hover:bg-[var(--nav-hover-bg)] transition-colors"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="shrink-0">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 19v-2a3 3 0 013-3M20 19v-2a3 3 0 00-3-3M9 9a3 3 0 106 0 3 3 0 00-6 0z" />
          </svg>
          Plan Tim &amp; Distribusi Kolom
        </button>
      )}

      {/* Copy untuk Excel — count suffix saat multi */}
      <button
        onClick={() => { onCopyExcel(menu.targetIds); onClose(); }}
        title="Salin baris ke clipboard dengan format Excel-ready (TSV)"
        className="w-full text-left flex items-center gap-2.5 px-3 py-1.5 hover:bg-[var(--nav-hover-bg)] transition-colors"
      >
        <span className="text-sm shrink-0" aria-hidden>📋</span>
        Copy untuk Excel{isMulti ? ` (${menu.targetIds.length})` : ""}
      </button>

      {/* Pindahkan ke … — hanya tampil kalau ada destinasi valid */}
      {destinations.length > 0 && (
        <>
          <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
          <div className="px-3 py-1 text-[11px] opacity-50 select-none">
            Pindahkan ke
          </div>
          {destinations.map((s) => (
            <button
              key={s}
              onClick={() => { onMove(menu.targetIds, s); onClose(); }}
              className="w-full text-left flex items-center gap-2.5 px-3 py-1.5 hover:bg-[var(--nav-hover-bg)] transition-colors"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: STATUS_COLOR[s] }}
              />
              {STATUS_LABEL[s]}
              {s === nextDefault && (
                <span className="ml-auto text-[10px] opacity-40">default</span>
              )}
            </button>
          ))}
        </>
      )}

      {/* Divider + Hapus */}
      <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
      <button
        onClick={() => { onDelete(menu.targetIds); onClose(); }}
        className="w-full text-left flex items-center gap-2.5 px-3 py-1.5 text-red-500 hover:bg-red-500/10 transition-colors"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="shrink-0">
          <path d="M1 3h10M4 3V2a1 1 0 011-1h2a1 1 0 011 1v1m1 0v7a1 1 0 01-1 1H4a1 1 0 01-1-1V3h8z"
            stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Hapus{isMulti ? ` (${menu.targetIds.length})` : ""}
      </button>
    </div>
  );
}
