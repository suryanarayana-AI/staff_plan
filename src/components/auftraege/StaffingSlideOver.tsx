"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { format } from "date-fns";
import type {
  Employee,
  ProjectStaffing,
  StaffingProposal,
  StaffingRole,
  SpecialistType,
} from "@/types";
import { computeDelta } from "@/lib/staffing";

// Panel Team Staffing & Column Distribution — clone chrome AuftragSlideOver
// (backdrop, slide-in kanan, Esc, scroll-lock, card, aksen biru). Menampilkan
// proposal dari engine (src/lib/staffing) lewat /api/staffing dan menulis ke
// Gantt lewat /api/staffing/[id]/apply.

const ROLE_OPTIONS: { value: StaffingRole; label: string }[] = [
  { value: "KOOR_UTAMA", label: "Koor Utama" },
  { value: "KOOR_PEMBANTU", label: "Koor Pembantu" },
  { value: "SPECIALIST", label: "Specialist" },
];

const SPECIALIST_OPTIONS: { value: SpecialistType | ""; label: string }[] = [
  { value: "", label: "—" },
  { value: "ATAP", label: "Atap" },
  { value: "FENSTER", label: "Jendela/Pintu" },
  { value: "UMGEBUNG", label: "Umgebung" },
  { value: "TANGGA", label: "Tangga" },
  { value: "STAHL", label: "Stahl" },
  { value: "PIPA", label: "Pipa" },
  { value: "LANTAI", label: "Lantai" },
  { value: "GENERAL", label: "General" },
];

type EditMember = {
  id?: string; // StaffingMember id (undefined = baris baru, belum disimpan)
  employeeId: string;
  employeeName: string;
  roleName: StaffingRole;
  specialistType: SpecialistType | "";
  allocatedColumns: number;
  isCoordinator: boolean;
};

type Props = {
  auftragId: string | null;
  title?: string;
  onClose: () => void;
  onApplied?: () => void;
  /** Tampilkan backdrop gelap+blur di belakang panel. Default false: di Gantt
   *  panel ini DOK bersebelahan (Gantt menyusut), jadi tak perlu backdrop. Di
   *  halaman Auftrag panel meng-overlay tabel → set true agar konsisten dengan
   *  AuftragSlideOver (sama-sama slide-over kanan dengan backdrop). */
  backdrop?: boolean;
};

const inputCls =
  "w-full px-2 py-1 rounded-md text-sm border outline-none transition-colors focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30";
const inputStyle: React.CSSProperties = {
  borderColor: "var(--border)",
  background: "var(--input-bg)",
  color: "var(--input-text)",
};

function fmt(d: string | null): string {
  if (!d) return "—";
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? "—" : format(date, "dd.MM");
}

/** Lebar dok panel (px). Dipakai juga GanttChart untuk memberi margin-kanan ke
 *  Gantt agar menyusut ke kiri saat panel terbuka (bersebelahan, bukan overlay). */
export const STAFFING_PANEL_WIDTH = 780;

export default function StaffingSlideOver({ auftragId, title, onClose, onApplied, backdrop = false }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [staffing, setStaffing] = useState<ProjectStaffing | null>(null);
  const [proposal, setProposal] = useState<StaffingProposal | null>(null);
  const [members, setMembers] = useState<EditMember[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  const [applying, setApplying] = useState(false);

  const budget = staffing?.collumBudget ?? 0;
  const planned = members.reduce((s, m) => s + (m.allocatedColumns || 0), 0);
  const delta = computeDelta(members.map((m) => ({ allocatedColumns: m.allocatedColumns })), budget);

  // Map proposal placement per memberId (info penempatan & tabrakan).
  const placementByMember = useMemo(() => {
    const map = new Map<string, StaffingProposal["placements"][number]>();
    for (const p of proposal?.placements ?? []) map.set(p.memberId, p);
    return map;
  }, [proposal]);

  const toEdit = useCallback((s: ProjectStaffing): EditMember[] => {
    return (s.members ?? []).map((m) => ({
      id: m.id,
      employeeId: m.employeeId,
      employeeName: m.employee?.name ?? "",
      roleName: (m.roleName as StaffingRole) || "SPECIALIST",
      specialistType: (m.specialistType as SpecialistType) || "",
      allocatedColumns: m.allocatedColumns,
      isCoordinator: m.isCoordinator,
    }));
  }, []);

  // Load staffing + proposal saat panel dibuka.
  useEffect(() => {
    if (!auftragId) return;
    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [sRes, eRes] = await Promise.all([
          fetch(`/api/staffing?auftragId=${encodeURIComponent(auftragId)}`),
          fetch("/api/employees"),
        ]);
        if (!sRes.ok) throw new Error(`Gagal memuat staffing (HTTP ${sRes.status})`);
        const sData = await sRes.json();
        const eData = await eRes.json().catch(() => []);
        if (!alive) return;
        setStaffing(sData.staffing);
        setProposal(sData.proposal ?? null);
        setMembers(toEdit(sData.staffing));
        setEmployees(Array.isArray(eData) ? eData : eData.employees ?? []);
        setDirty(false);
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [auftragId, toEdit]);

  // Esc untuk tutup. TANPA scroll-lock: panel ini DOK bersebelahan (bukan overlay),
  // Gantt di kiri tetap bisa di-scroll & dilihat saat panel terbuka.
  useEffect(() => {
    if (!auftragId) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending && !applying) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [auftragId, onClose, pending, applying]);

  if (!auftragId) return null;

  function patchMember(idx: number, patch: Partial<EditMember>) {
    setMembers((list) => list.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
    setDirty(true);
  }
  function removeMember(idx: number) {
    setMembers((list) => list.filter((_, i) => i !== idx));
    setDirty(true);
  }
  function addMember(employeeId: string) {
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return;
    setMembers((list) => [
      ...list,
      {
        employeeId: emp.id,
        employeeName: emp.name,
        roleName: "SPECIALIST",
        specialistType: "",
        allocatedColumns: 0,
        isCoordinator: false,
      },
    ]);
    setDirty(true);
  }

  // Bagi rata: budget dibagi RATA ke semua anggota sebagai TITIK AWAL yang
  // prediktabel (mis. 45 → 8/8/8/7/7/7). Admin lalu sesuaikan manual sesuai
  // project di kiri; engine tetap mendeteksi & menyarankan saat tabrakan.
  function autoDistribute() {
    const n = members.length;
    if (n === 0) return;
    const base = Math.floor(budget / n);
    const rem = budget - base * n; // `rem` anggota pertama dapat +1
    setMembers((list) => list.map((m, i) => ({ ...m, allocatedColumns: base + (i < rem ? 1 : 0) })));
    setDirty(true);
  }

  // Terapkan usulan distribusi engine (server-computed, per memberId). Hanya untuk
  // anggota yang SUDAH tersimpan (punya id); anggota baru perlu Simpan dulu agar
  // ikut dihitung kapasitasnya.
  function applySuggestion(
    suggestions: { memberId: string; columns: number }[] | null | undefined,
    label: string,
  ) {
    if (!suggestions || suggestions.length === 0) return;
    const byId = new Map(suggestions.map((s) => [s.memberId, s.columns]));
    setMembers((list) =>
      list.map((m) => (m.id && byId.has(m.id) ? { ...m, allocatedColumns: byId.get(m.id) as number } : m)),
    );
    setDirty(true);
    setInfo(`${label} diterapkan ke kolom — periksa, lalu Simpan.`);
  }

  // Terapkan usulan resolusi tabrakan dari engine ke angka kolom + tambah anggota.
  function applyProposal() {
    if (!proposal) return;
    const next: EditMember[] = members.map((m) => {
      if (!m.id) return m;
      const p = placementByMember.get(m.id);
      return p ? { ...m, allocatedColumns: p.allocatedColumns } : m;
    });
    for (const am of proposal.addedMembers) {
      const emp = employees.find((e) => e.id === am.employeeId);
      next.push({
        employeeId: am.employeeId,
        employeeName: emp?.name ?? am.employeeId,
        roleName: "SPECIALIST",
        specialistType: am.specialistType,
        allocatedColumns: am.columns,
        isCoordinator: false,
      });
    }
    setMembers(next);
    setDirty(true);
    setInfo("Usulan engine diterapkan ke angka kolom — periksa, lalu Simpan.");
  }

  function save() {
    if (!staffing) return;
    setError(null);
    setInfo(null);
    startTransition(async () => {
      const res = await fetch(`/api/staffing/${staffing.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          members: members.map((m, i) => ({
            employeeId: m.employeeId,
            roleName: m.roleName,
            specialistType: m.specialistType,
            allocatedColumns: m.allocatedColumns,
            isCoordinator: m.isCoordinator,
            order: i,
          })),
        }),
      });
      if (!res.ok) {
        setError(`Gagal menyimpan (HTTP ${res.status})`);
        return;
      }
      const data = await res.json();
      setStaffing(data.staffing);
      setProposal(data.proposal ?? null);
      setMembers(toEdit(data.staffing));
      setDirty(false);
      setInfo("Tersimpan.");
    });
  }

  function apply() {
    if (!staffing) return;
    if (dirty) {
      setError("Simpan dulu sebelum Apply.");
      return;
    }
    setError(null);
    setInfo(null);
    setApplying(true);
    (async () => {
      try {
        const res = await fetch(`/api/staffing/${staffing.id}/apply`, { method: "POST" });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setError((data.warnings ?? []).join(" ") || `Gagal apply (HTTP ${res.status})`);
          return;
        }
        setStaffing((s) => (s ? { ...s, status: data.status } : s));
        const warn = (data.warnings ?? []) as string[];
        setInfo(
          `Apply selesai — ${data.written} bar ditulis ke Gantt.` +
            (warn.length ? " " + warn.join(" ") : ""),
        );
        onApplied?.();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setApplying(false);
      }
    })();
  }

  const deltaColor = delta === 0 ? "var(--text-secondary)" : delta > 0 ? "#dc2626" : "#b45309";
  const deltaText = delta === 0 ? "0" : delta > 0 ? `+${delta}` : `${delta}`;
  const usedEmpIds = new Set(members.map((m) => m.employeeId));
  const availableEmps = employees.filter((e) => !usedEmpIds.has(e.id) && e.status === "ACTIVE");
  // Tipe specialist terderivasi dari skill (dari proposal.candidates) untuk hint picker.
  const candTypeById = new Map((proposal?.candidates ?? []).map((c) => [c.employeeId, c.specialistType]));

  return (
    <>
      {backdrop && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity"
          onClick={() => !pending && !applying && onClose()}
          aria-label="Tutup panel staffing"
        />
      )}
    <aside
      className="fixed top-0 right-0 z-50 h-full shadow-2xl flex flex-col animate-slide-in-right"
      style={{ width: STAFFING_PANEL_WIDTH, maxWidth: "100vw", background: "var(--background)", borderLeft: "1px solid var(--border)" }}
      role="dialog"
      aria-label="Team Staffing"
    >
        {/* Header */}
        <div className="shrink-0 px-5 py-3 border-b flex items-center justify-between" style={{ borderColor: "var(--border)" }}>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-widest opacity-50">Team Staffing & Column Distribution</div>
            <div className="text-sm font-medium truncate">
              <span>{title || "Project"}</span>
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

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Ringkasan: Budget · Planned · Delta · Anchor · status */}
          <div className="card p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Stat label="Budget (Collum)" value={String(budget)} />
            <Stat label="Planned" value={String(planned)} />
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wide opacity-50">Delta</span>
              <span className="text-lg font-semibold tabular-nums" style={{ color: deltaColor }}>
                {deltaText}
                <span className="ml-1 text-[11px] font-normal opacity-60">
                  {delta === 0 ? "pas" : delta > 0 ? "over" : "under"}
                </span>
              </span>
            </div>
            <Stat label="Anchor (Send)" value={fmt(staffing?.anchorDate ?? null)} />
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wide opacity-50">Status</span>
              <span
                className="text-xs font-semibold px-2 py-0.5 rounded-full w-fit"
                style={{
                  background: staffing?.status === "APPLIED" ? "rgba(5,150,105,.15)" : "rgba(29,78,216,.12)",
                  color: staffing?.status === "APPLIED" ? "#059669" : "#1d4ed8",
                }}
              >
                {staffing?.status ?? "DRAFT"}
              </span>
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 rounded bg-red-100 dark:bg-red-900/25 border border-red-200 dark:border-red-700/50 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {info && (
            <div className="px-3 py-2 rounded border text-xs" style={{ background: "rgba(5,150,105,.08)", borderColor: "rgba(5,150,105,.3)", color: "#059669" }}>
              {info}
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center text-sm opacity-60">Memuat…</div>
          ) : (
            <>
              {/* Tabel tim (full-bleed) */}
              <div className="card overflow-hidden p-0">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left" style={{ background: "var(--bg-muted)" }}>
                      <Th>#</Th>
                      <Th>Anggota</Th>
                      <Th>Peran</Th>
                      <Th>Spesialis</Th>
                      <Th className="w-20 text-right">Kolom</Th>
                      <Th className="w-48" title="Mini-timeline: project lama (abu) · bar anggota (biru) · ruang kosong">Jadwal &amp; ruang kosong</Th>
                      <Th className="w-16 text-center">Koor</Th>
                      <Th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m, i) => {
                      const p = m.id ? placementByMember.get(m.id) : undefined;
                      const collision = !dirty && p ? p.placedColumns < p.allocatedColumns : false;
                      return (
                        <tr key={m.id ?? `new-${i}`} className="border-t" style={{ borderColor: "var(--border)" }}>
                          <Td className="opacity-40 tabular-nums">{i + 1}</Td>
                          <Td className="font-medium">
                            {m.employeeName || m.employeeId}
                            {m.isCoordinator && (
                              <span
                                className="ml-1 font-bold text-blue-600"
                                title={`Koordinator — kumpul project @ Send${p?.coordinatorMarkDate ? ` (${fmt(p.coordinatorMarkDate)})` : ""}`}
                              >
                                ✕
                              </span>
                            )}
                          </Td>
                          <Td>
                            <select
                              value={m.roleName}
                              onChange={(e) => patchMember(i, { roleName: e.target.value as StaffingRole })}
                              className={inputCls}
                              style={inputStyle}
                            >
                              {ROLE_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                          </Td>
                          <Td>
                            <select
                              value={m.specialistType}
                              onChange={(e) => patchMember(i, { specialistType: e.target.value as SpecialistType | "" })}
                              className={inputCls}
                              style={inputStyle}
                            >
                              {SPECIALIST_OPTIONS.map((o) => (
                                <option key={o.value || "none"} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                          </Td>
                          <Td className="text-right">
                            <input
                              type="number"
                              min={0}
                              value={m.allocatedColumns}
                              onChange={(e) => patchMember(i, { allocatedColumns: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                              className={inputCls + " text-right tabular-nums"}
                              style={inputStyle}
                            />
                          </Td>
                          <Td>
                            {p ? (
                              <div className={dirty ? "opacity-50" : ""}>
                                <MiniStrip window={proposal?.window ?? null} placement={p} />
                                <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                                  <span
                                    style={{ color: collision ? "#dc2626" : "var(--text-muted)" }}
                                    title="Ruang kosong = hari kerja bebas dari Send mundur sampai project lama"
                                  >
                                    kosong {p.freeColumns > 99 ? "99+" : p.freeColumns}
                                  </span>
                                  {collision && (
                                    <span className="font-semibold text-red-600" title={`Hanya ${p.placedColumns}/${p.allocatedColumns} kolom muat`}>
                                      ⚠ {p.placedColumns}/{p.allocatedColumns}
                                    </span>
                                  )}
                                  {p.start && <span className="opacity-50">· {fmt(p.start)}–{fmt(p.end)}</span>}
                                </div>
                              </div>
                            ) : (
                              <span className="opacity-30 text-xs">{dirty ? "simpan untuk lihat" : "—"}</span>
                            )}
                          </Td>
                          <Td className="text-center">
                            <input
                              type="checkbox"
                              checked={m.isCoordinator}
                              onChange={(e) => patchMember(i, { isCoordinator: e.target.checked })}
                              className="accent-blue-600"
                              title="Koordinator (tanda x di tanggal Send)"
                            />
                          </Td>
                          <Td className="text-center">
                            <button
                              type="button"
                              onClick={() => removeMember(i)}
                              className="text-red-500 hover:text-red-600 transition-colors"
                              title="Hapus anggota"
                            >
                              ✕
                            </button>
                          </Td>
                        </tr>
                      );
                    })}
                    {members.length === 0 && (
                      <tr>
                        <Td colSpan={8} className="text-center py-6 opacity-50">Belum ada anggota tim.</Td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {/* Tambah anggota */}
                <div className="border-t p-3 flex items-center gap-2" style={{ borderColor: "var(--border)" }}>
                  <span className="text-xs opacity-50 shrink-0">Tambah anggota:</span>
                  <select
                    value=""
                    onChange={(e) => { if (e.target.value) addMember(e.target.value); }}
                    className={inputCls + " max-w-xs"}
                    style={inputStyle}
                  >
                    <option value="">+ pilih staff…</option>
                    {availableEmps.map((e) => {
                      const t = candTypeById.get(e.id);
                      const skill = t && t !== "GENERAL" ? ` · ${t}` : "";
                      return (
                        <option key={e.id} value={e.id}>
                          {e.name}{skill}{e.position ? ` — ${e.position}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Usulan engine (resolusi tabrakan) */}
              {proposal && (proposal.spills.length > 0 || proposal.addedMembers.length > 0 || proposal.unresolvedColumns > 0 || proposal.warnings.length > 0) && (
                <div className="card p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Usulan engine</h3>
                    {(proposal.spills.length > 0 || proposal.addedMembers.length > 0) && (
                      <button
                        type="button"
                        onClick={applyProposal}
                        className="text-xs px-2.5 py-1 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors"
                      >
                        Terapkan usulan ke kolom
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] opacity-60">
                    Ini baru <b>usulan</b> — klik &quot;Terapkan usulan ke kolom&quot; lalu <b>Simpan</b> agar tabrakan benar-benar hilang.
                  </p>
                  <ul className="text-xs space-y-1 opacity-90">
                    {proposal.spills.map((s, i) => (
                      <li key={`sp-${i}`}>↪ Alihkan <b>{s.columns}</b> kolom ke rekan ({memberName(members, placementByMember, s.toMemberId)}).</li>
                    ))}
                    {proposal.addedMembers.map((a, i) => (
                      <li key={`am-${i}`}>＋ Tambah anggota <b>{employeeName(employees, a.employeeId)}</b> ({a.specialistType}) {a.columns} kolom.</li>
                    ))}
                    {proposal.unresolvedColumns > 0 && (
                      <li className="text-red-600 font-medium">⚠ {proposal.unresolvedColumns} kolom belum bisa ditempatkan (UNRESOLVED).</li>
                    )}
                    {proposal.warnings.map((w, i) => (
                      <li key={`w-${i}`} className="opacity-70">• {w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer aksi */}
        <div className="shrink-0 px-5 py-3 border-t flex items-center gap-2" style={{ borderColor: "var(--border)" }}>
          <button
            type="button"
            onClick={autoDistribute}
            disabled={loading || members.length === 0}
            className="px-3 py-1.5 rounded-md text-sm transition-colors disabled:opacity-50"
            style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
            title="Bagi budget kolom RATA buta ke semua anggota (abaikan kapasitas) — titik awal sederhana."
          >
            ⚖ Bagi rata
          </button>
          <button
            type="button"
            onClick={() => applySuggestion(proposal?.suggestedEven, "Bagi cerdas")}
            disabled={loading || !proposal?.suggestedEven?.length}
            className="px-3 py-1.5 rounded-md text-sm transition-colors disabled:opacity-50"
            style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
            title="Bagi rata TAPI sadar kapasitas: dibatasi free runway tiap orang (minim tabrakan). Berlaku untuk anggota tersimpan."
          >
            ⚡ Bagi cerdas
          </button>
          <button
            type="button"
            onClick={() => applySuggestion(proposal?.suggestedSpec, "Bagi sesuai spesifikasi")}
            disabled={loading || !proposal?.suggestedSpec?.length}
            className="px-3 py-1.5 rounded-md text-sm transition-colors disabled:opacity-50"
            style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}
            title={
              proposal?.suggestedSpec?.length
                ? "Bagi mengikuti jam ProjectSpec per spesialis (sadar kapasitas). Berlaku untuk anggota tersimpan."
                : "Project belum punya ProjectSpec / requirement — tak ada acuan jam."
            }
          >
            📋 Sesuai spec
          </button>
          <div className="ml-auto flex items-center gap-2">
            {dirty && <span className="text-xs text-amber-600">belum disimpan</span>}
            <button
              type="button"
              onClick={save}
              disabled={pending || loading || !dirty}
              className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors disabled:opacity-50"
              style={{ background: "var(--bg-subtle)", color: "var(--text-secondary)" }}
            >
              {pending ? "Menyimpan…" : "Simpan"}
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={applying || loading || dirty}
              className="px-4 py-1.5 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors"
              title={dirty ? "Simpan dulu sebelum apply" : "Tulis komposisi tim ke Gantt Planning"}
            >
              {applying ? "Menerapkan…" : "Apply ke Gantt"}
            </button>
          </div>
        </div>
    </aside>
    </>
  );
}

// Mini-timeline per baris: project lama (abu) · bar anggota (biru/merah jika
// tabrakan) · sisanya = ruang kosong. Memberi konteks visual saat admin membagi.
function MiniStrip({
  window,
  placement,
}: {
  window: { start: string; end: string } | null;
  placement: StaffingProposal["placements"][number];
}) {
  if (!window) return <div className="h-3 w-[160px] rounded" style={{ background: "var(--bg-muted)" }} />;
  const DAY = 86400000;
  const w0 = new Date(window.start).getTime();
  const w1 = new Date(window.end).getTime() + DAY; // inklusif hari Send
  const span = Math.max(DAY, w1 - w0);
  const seg = (s: number, e: number) => {
    const left = Math.max(0, Math.min(100, ((s - w0) / span) * 100));
    const right = Math.max(0, Math.min(100, ((e - w0) / span) * 100));
    return { left: `${left}%`, width: `${Math.max(1.5, right - left)}%` };
  };
  const collision = placement.placedColumns < placement.allocatedColumns;
  return (
    <div
      className="relative h-3 w-[160px] overflow-hidden rounded"
      style={{ background: "var(--bg-subtle)" }}
      title="Project lama (abu) · bar anggota (biru) · sisanya ruang kosong"
    >
      {placement.busy.map((b, i) => (
        <div
          key={i}
          className="absolute top-0 bottom-0"
          style={{ ...seg(new Date(b.start).getTime(), new Date(b.end).getTime() + DAY), background: "var(--text-muted)", opacity: 0.45 }}
        />
      ))}
      {placement.start && placement.end && (
        <div
          className="absolute top-0 bottom-0 rounded-sm"
          style={{ ...seg(new Date(placement.start).getTime(), new Date(placement.end).getTime() + DAY), background: collision ? "#dc2626" : "#1d4ed8" }}
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[10px] uppercase tracking-wide opacity-50">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function Th({ children, className = "", title }: { children?: React.ReactNode; className?: string; title?: string }) {
  return <th title={title} className={`px-3 py-2 text-[11px] uppercase tracking-wide opacity-60 font-semibold ${className}`}>{children}</th>;
}

function Td({ children, className = "", colSpan }: { children?: React.ReactNode; className?: string; colSpan?: number }) {
  return <td className={`px-3 py-1.5 align-middle ${className}`} colSpan={colSpan}>{children}</td>;
}

function memberName(
  members: EditMember[],
  placementByMember: Map<string, StaffingProposal["placements"][number]>,
  memberId: string,
): string {
  const m = members.find((x) => x.id === memberId);
  if (m) return m.employeeName || m.employeeId;
  const p = placementByMember.get(memberId);
  return p?.employeeId ?? memberId;
}

function employeeName(employees: Employee[], employeeId: string): string {
  return employees.find((e) => e.id === employeeId)?.name ?? employeeId;
}
