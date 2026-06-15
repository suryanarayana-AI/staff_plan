"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { format } from "date-fns";
import ConfirmDialog from "@/components/ConfirmDialog";
import type { Employee, LeaveWithEmployee, LeaveType, LeaveStatus } from "@/types";
import { differenceInCalendarDays } from "date-fns";
import {
  LEAVE_COLORS, LEAVE_PRESETS, detectPreset, minutesToHHMM, hhmmToMinutes,
  leaveHours, WORK_DAY_START_MIN, WORK_DAY_END_MIN,
  LEAVE_QUOTAS, computeLeaveUsage, findLeaveConflicts,
  type LeavePreset,
} from "@/lib/gantt-utils";

type Props = {
  leave: LeaveWithEmployee | null;
  employees: Employee[];
  /** All existing leaves — used for per-employee quota tracker and
   *  conflict detection before submit. */
  allLeaves: LeaveWithEmployee[];
  prefilledEmployeeId: string;
  prefilledDate: Date | null;
  /** Optional prefilled end date — lets Shift+drag on cells pre-fill a
   *  multi-day range so the modal opens ready-to-submit. */
  prefilledEndDate?: Date | null;
  /** Optional prefilled time range (in minutes since 00:00). Enables
   *  quick-action context-menu flows like "Half AM" that carve hours out
   *  of an existing project bar. */
  prefilledStartMinute?: number;
  prefilledEndMinute?: number;
  onSave: (data: {
    employeeId: string;
    startDate: string;
    endDate: string;
    startMinute: number;
    endMinute: number;
    leaveType: LeaveType;
    status: LeaveStatus;
    reason: string;
  }) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  /** Called after the attachment endpoint returns — lets parent sync state. */
  onAttachmentChange?: (updated: LeaveWithEmployee) => void;
  onClose: () => void;
};

const LEAVE_TYPES: { value: LeaveType; label: string }[] = [
  { value: "SAKIT", label: "Sakit" },
  { value: "CUTI", label: "Cuti" },
  { value: "IZIN_PRIBADI", label: "Izin Pribadi" },
  { value: "DINAS_LUAR", label: "Dinas Luar" },
];

const PRESET_CHIPS: { value: LeavePreset; label: string; hint: string }[] = [
  { value: "FULL",   label: "Full Day", hint: "08:00 – 17:00" },
  { value: "AM",     label: "Half AM",  hint: "08:00 – 12:00" },
  { value: "PM",     label: "Half PM",  hint: "13:00 – 17:00" },
  { value: "CUSTOM", label: "Custom",   hint: "Pilih jam" },
];

export default function LeaveModal({
  leave, employees, allLeaves,
  prefilledEmployeeId, prefilledDate, prefilledEndDate,
  prefilledStartMinute, prefilledEndMinute,
  onSave, onDelete, onAttachmentChange, onClose,
}: Props) {
  const isEdit = !!leave;
  const dialogRef = useRef<HTMLDivElement>(null);

  const initialStart = leave?.startMinute ?? prefilledStartMinute ?? WORK_DAY_START_MIN;
  const initialEnd = leave?.endMinute ?? prefilledEndMinute ?? WORK_DAY_END_MIN;

  const [employeeId, setEmployeeId] = useState(leave?.employeeId || prefilledEmployeeId || "");
  const [leaveType, setLeaveType] = useState<LeaveType>((leave?.leaveType as LeaveType) || "IZIN_PRIBADI");
  const [startMinute, setStartMinute] = useState<number>(initialStart);
  const [endMinute, setEndMinute] = useState<number>(initialEnd);
  const [preset, setPreset] = useState<LeavePreset>(detectPreset(initialStart, initialEnd));
  const [startDate, setStartDate] = useState(
    leave ? format(new Date(leave.date), "yyyy-MM-dd")
    : prefilledDate ? format(prefilledDate, "yyyy-MM-dd")
    : format(new Date(), "yyyy-MM-dd")
  );
  const [endDate, setEndDate] = useState(
    leave ? format(new Date(leave.date), "yyyy-MM-dd")
    : prefilledEndDate ? format(prefilledEndDate, "yyyy-MM-dd")
    : prefilledDate ? format(prefilledDate, "yyyy-MM-dd")
    : format(new Date(), "yyyy-MM-dd")
  );
  const [reason, setReason] = useState(leave?.reason || "");
  const [status, setStatus] = useState<LeaveStatus>((leave?.status as LeaveStatus) || "PENDING");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [submitError, setSubmitError] = useState("");

  // Attachment state — tracks the latest known state after upload/remove so
  // the UI updates without waiting for the parent list to refresh.
  const [attachmentPath, setAttachmentPath] = useState<string | null>(leave?.attachmentPath ?? null);
  const [attachmentName, setAttachmentName] = useState<string | null>(leave?.attachmentName ?? null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (showDeleteConfirm) setShowDeleteConfirm(false); else onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const els = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
        );
        const first = els[0], last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose, showDeleteConfirm]);

  const isRange = startDate !== endDate;

  // Force Full Day when range is multi-day
  useEffect(() => {
    if (isRange && preset !== "FULL") {
      const p = LEAVE_PRESETS.FULL;
      setPreset("FULL");
      setStartMinute(p.startMin);
      setEndMinute(p.endMin);
    }
  }, [isRange, preset]);

  const handlePresetChange = (p: LeavePreset) => {
    setPreset(p);
    if (p !== "CUSTOM") {
      const { startMin, endMin } = LEAVE_PRESETS[p];
      setStartMinute(startMin);
      setEndMinute(endMin);
    }
  };

  const handleTimeChange = (which: "start" | "end", value: string) => {
    const min = hhmmToMinutes(value);
    if (which === "start") setStartMinute(min);
    else setEndMinute(min);
    setPreset(detectPreset(
      which === "start" ? min : startMinute,
      which === "end" ? min : endMinute,
    ));
  };

  const validTimeRange = startMinute < endMinute;
  const durationHours = leaveHours(startMinute, endMinute);

  // Quota tracker — usage for selected employee + type in the date's year
  const targetYear = useMemo(() => new Date(startDate).getFullYear(), [startDate]);
  const usage = useMemo(
    () => (employeeId ? computeLeaveUsage(employeeId, allLeaves, targetYear) : null),
    [employeeId, allLeaves, targetYear],
  );
  const quota = LEAVE_QUOTAS[leaveType] ?? 0;
  const usedDays = usage?.[leaveType] ?? 0;
  const remainingDays = Math.max(0, quota - usedDays);
  const thisRequestDays = (endMinute - startMinute) / 60 / 9; // day-equivalent
  const wouldExceed = quota > 0 && usedDays + thisRequestDays > quota + 0.001;

  // Conflict detection against existing leaves on the same day
  const conflicts = useMemo(() => {
    if (!employeeId || !validTimeRange) return [];
    const base = new Date(startDate);
    return findLeaveConflicts(
      employeeId, base, startMinute, endMinute, allLeaves, leave?.id,
    );
  }, [employeeId, startDate, startMinute, endMinute, allLeaves, leave?.id, validTimeRange]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validTimeRange) return;
    setSubmitError("");
    setSaving(true);
    try {
      await onSave({
        employeeId,
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        startMinute,
        endMinute,
        leaveType,
        status,
        reason,
      });
    } catch (err) {
      setSubmitError((err as Error).message || "Gagal menyimpan izin");
    } finally { setSaving(false); }
  };

  const handleUpload = async (file: File) => {
    if (!leave) return;
    setUploadError("");
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/leaves/${leave.id}/attachment`, { method: "POST", body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Server ${res.status}`);
      }
      const updated: LeaveWithEmployee = await res.json();
      setAttachmentPath(updated.attachmentPath ?? null);
      setAttachmentName(updated.attachmentName ?? null);
      onAttachmentChange?.(updated);
    } catch (err) {
      setUploadError((err as Error).message || "Gagal mengupload file");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemoveAttachment = async () => {
    if (!leave) return;
    setUploadError("");
    setUploading(true);
    try {
      const res = await fetch(`/api/leaves/${leave.id}/attachment`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Server ${res.status}`);
      const updated: LeaveWithEmployee = await res.json();
      setAttachmentPath(null);
      setAttachmentName(null);
      onAttachmentChange?.(updated);
    } catch (err) {
      setUploadError((err as Error).message || "Gagal menghapus lampiran");
    } finally {
      setUploading(false);
    }
  };

  // Range span in calendar days — used to enforce "surat sakit wajib >2 hari"
  // soft rule for SAKIT leaves.
  const rangeDays = useMemo(
    () => Math.max(1, differenceInCalendarDays(new Date(endDate), new Date(startDate)) + 1),
    [startDate, endDate],
  );
  const requiresAttachment = leaveType === "SAKIT" && rangeDays > 2;

  const handleDeleteConfirm = async () => {
    if (!onDelete || !leave || deleting) return;
    setDeleting(true);
    setShowDeleteConfirm(false);
    try { await onDelete(leave.id); } finally { setDeleting(false); }
  };

  const busy = saving || deleting;
  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    color: "var(--input-text)",
    width: "100%",
    borderRadius: "0.5rem",
    padding: "0.5rem 0.75rem",
    fontSize: "0.875rem",
  };
  const inputFocusCls = "focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-colors";
  const typeColor = LEAVE_COLORS[leaveType];

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-modal-title"
          className="w-full max-w-md rounded-2xl shadow-2xl mx-4 max-h-[90vh] overflow-y-auto"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between px-5 py-4 sticky top-0 z-10"
            style={{ background: "var(--bg-elevated)", borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ backgroundColor: typeColor.bg, color: typeColor.text }}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </span>
              <div>
                <h3 id="leave-modal-title" className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                  {isEdit ? "Edit Izin" : "Tambah Izin"}
                </h3>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {isEdit ? "Ubah data izin karyawan" : "Rekam izin (full / setengah hari / per jam)"}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              disabled={busy}
              className="flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-50 transition-colors"
              style={{ color: "var(--text-muted)" }}
              onMouseEnter={e => { e.currentTarget.style.background = "var(--nav-hover-bg)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
              onMouseLeave={e => { e.currentTarget.style.background = ""; e.currentTarget.style.color = "var(--text-muted)"; }}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-4">

            {/* Employee */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Karyawan
              </label>
              <select
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                required
                disabled={busy}
                className={inputFocusCls}
                style={{ ...inputStyle, opacity: busy ? 0.6 : 1 }}
              >
                <option value="">Pilih karyawan…</option>
                {employees.filter((e) => e.status === "ACTIVE").map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </div>

            {/* Leave type */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  Jenis Izin
                </label>
                {employeeId && quota > 0 && (
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                      wouldExceed
                        ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-700/50"
                        : remainingDays < quota * 0.25
                        ? "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700/50"
                        : "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/50"
                    }`}
                    title={`Terpakai tahun ${targetYear}: ${usedDays.toFixed(usedDays % 1 ? 1 : 0)} dari ${quota} hari`}
                  >
                    {usedDays.toFixed(usedDays % 1 ? 1 : 0)}/{quota} hari · sisa {remainingDays.toFixed(remainingDays % 1 ? 1 : 0)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {LEAVE_TYPES.map((t) => {
                  const c = LEAVE_COLORS[t.value];
                  const active = leaveType === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      disabled={busy}
                      onClick={() => setLeaveType(t.value)}
                      className="flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-2.5 text-center transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      style={active ? {
                        borderColor: c.border,
                        backgroundColor: c.bg,
                        color: c.text,
                      } : {
                        borderColor: "var(--border)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.border }} />
                      <span className="text-[10px] font-semibold leading-tight">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Duration preset */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  Durasi
                </label>
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-100 dark:bg-blue-900/30 px-2 py-0.5 rounded-full">
                  {validTimeRange ? `${durationHours.toFixed(durationHours % 1 ? 1 : 0)} jam` : "—"}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {PRESET_CHIPS.map((p) => {
                  const disabled = busy || (isRange && p.value !== "FULL");
                  const active = preset === p.value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      disabled={disabled}
                      onClick={() => handlePresetChange(p.value)}
                      className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-1.5 py-2 text-center transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={active
                        ? { borderColor: "#3b82f6", background: "color-mix(in srgb, #3b82f6 15%, var(--bg-elevated))", color: "var(--nav-active-text, #1d4ed8)" }
                        : { borderColor: "var(--border)", color: "var(--text-secondary)" }
                      }
                    >
                      <span className="text-xs font-semibold leading-tight">{p.label}</span>
                      <span className="text-[9px] leading-tight" style={{ color: "var(--text-muted)" }}>{p.hint}</span>
                    </button>
                  );
                })}
              </div>

              {/* Custom time pickers */}
              {preset === "CUSTOM" && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>Mulai</label>
                    <input
                      type="time"
                      value={minutesToHHMM(startMinute)}
                      onChange={(e) => handleTimeChange("start", e.target.value)}
                      step={900}
                      disabled={busy}
                      className={inputFocusCls}
                      style={{ ...inputStyle, opacity: busy ? 0.6 : 1 }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>Selesai</label>
                    <input
                      type="time"
                      value={minutesToHHMM(endMinute)}
                      onChange={(e) => handleTimeChange("end", e.target.value)}
                      step={900}
                      disabled={busy}
                      className={inputFocusCls}
                      style={{ ...inputStyle, opacity: busy ? 0.6 : 1 }}
                    />
                  </div>
                </div>
              )}
              {!validTimeRange && (
                <p className="mt-1.5 text-[11px] text-red-600">
                  Jam selesai harus lebih besar dari jam mulai.
                </p>
              )}
              {isRange && (
                <p className="mt-1.5 text-[11px] text-amber-600">
                  Range multi-hari hanya mendukung Full Day.
                </p>
              )}
            </div>

            {/* Dates */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Tanggal
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>Dari</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => { setStartDate(e.target.value); if (e.target.value > endDate) setEndDate(e.target.value); }}
                    required
                    disabled={busy || isEdit}
                    className={inputFocusCls}
                    style={{ ...inputStyle, opacity: busy || isEdit ? 0.6 : 1 }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>Sampai</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                    disabled={busy || isEdit}
                    min={startDate}
                    className={inputFocusCls}
                    style={{ ...inputStyle, opacity: busy || isEdit ? 0.6 : 1 }}
                  />
                </div>
              </div>
              {isEdit && (
                <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Tanggal tidak dapat diubah setelah dibuat — hapus &amp; buat ulang bila perlu.
                </p>
              )}
            </div>

            {/* Approval status */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Status Persetujuan
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { v: "PENDING",  label: "Pending",  hint: "Menunggu",  border: "#F59E0B", mix: "#F59E0B", textLight: "#92400E", textDark: "#fbbf24" },
                  { v: "APPROVED", label: "Approved", hint: "Disetujui", border: "#10B981", mix: "#10B981", textLight: "#065F46", textDark: "#34d399" },
                  { v: "REJECTED", label: "Rejected", hint: "Ditolak",   border: "#EF4444", mix: "#EF4444", textLight: "#991B1B", textDark: "#f87171" },
                ] as const).map((s) => {
                  const active = status === s.v;
                  return (
                    <button
                      key={s.v}
                      type="button"
                      disabled={busy}
                      onClick={() => setStatus(s.v)}
                      className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-1.5 py-2 text-center transition-all disabled:opacity-40"
                      style={active
                        ? { borderColor: s.border, background: `color-mix(in srgb, ${s.mix} 15%, var(--bg-elevated))`, color: s.border }
                        : { borderColor: "var(--border)", color: "var(--text-secondary)" }
                      }
                    >
                      <span className="text-xs font-semibold leading-tight">{s.label}</span>
                      <span className="text-[9px] leading-tight" style={{ color: "var(--text-muted)" }}>{s.hint}</span>
                    </button>
                  );
                })}
              </div>
              {isEdit && leave?.decidedAt && status !== "PENDING" && (
                <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Diputuskan pada {format(new Date(leave.decidedAt), "dd MMM yyyy HH:mm")}
                </p>
              )}
            </div>

            {/* Reason */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Alasan
                <span className="ml-1 font-normal normal-case" style={{ color: "var(--text-muted)" }}>(opsional)</span>
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                disabled={busy}
                placeholder="Contoh: demam, keperluan keluarga…"
                className={`${inputFocusCls} resize-none`}
                style={{ ...inputStyle, opacity: busy ? 0.6 : 1 }}
              />
            </div>

            {/* Attachment */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  Lampiran
                  <span className="ml-1 font-normal normal-case" style={{ color: "var(--text-muted)" }}>(PDF / gambar, maks 8 MB)</span>
                </label>
                {requiresAttachment && !attachmentPath && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-700/50">
                    Wajib surat dokter
                  </span>
                )}
              </div>
              {!isEdit ? (
                <div
                  className="rounded-lg border-dashed px-3 py-3 text-[11px]"
                  style={{ border: "1px dashed var(--border)", color: "var(--text-muted)" }}
                >
                  Simpan izin terlebih dahulu untuk mengunggah lampiran.
                </div>
              ) : attachmentPath ? (
                <div
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-2"
                  style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)" }}
                >
                  <a
                    href={attachmentPath}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 min-w-0 text-sm text-blue-600 hover:underline"
                  >
                    <svg className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" />
                    </svg>
                    <span className="truncate">{attachmentName || "Lampiran"}</span>
                  </a>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading || busy}
                      className="text-[11px] font-medium px-2 py-1 rounded disabled:opacity-50 transition-colors"
                      style={{ color: "var(--text-secondary)" }}
                      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                    >
                      Ganti
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveAttachment}
                      disabled={uploading || busy}
                      className="text-[11px] font-medium text-red-600 hover:text-red-700 px-2 py-1 rounded hover:bg-red-100 dark:hover:bg-red-900/20 disabled:opacity-50 transition-colors"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || busy}
                  className="w-full flex items-center justify-center gap-2 rounded-lg border-2 border-dashed px-3 py-3 text-xs font-medium transition-colors disabled:opacity-50"
                  style={requiresAttachment
                    ? { borderColor: "#fca5a5", color: "#dc2626", background: "rgba(254,242,242,0.5)" }
                    : { borderColor: "var(--border)", color: "var(--text-secondary)" }
                  }
                  onMouseEnter={e => { if (!requiresAttachment) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                  onMouseLeave={e => { if (!requiresAttachment) (e.currentTarget as HTMLButtonElement).style.background = ""; }}
                >
                  {uploading ? (
                    <>
                      <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                        <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                      </svg>
                      Mengunggah…
                    </>
                  ) : (
                    <>
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l-3 3m3-3l3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" />
                      </svg>
                      Upload surat / bukti
                    </>
                  )}
                </button>
              )}
              <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(f); }}
              />
              {uploadError && <p className="mt-1.5 text-[11px] text-red-600">{uploadError}</p>}
            </div>

            {conflicts.length > 0 && !isRange && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-700/50 bg-amber-100 dark:bg-amber-900/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex gap-2">
                <svg className="h-4 w-4 flex-shrink-0 mt-px" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.732 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                </svg>
                <div>
                  <div className="font-semibold">Bentrok dengan izin lain</div>
                  <ul className="mt-0.5 leading-snug">
                    {conflicts.map((c) => (
                      <li key={c.id}>
                        • {LEAVE_COLORS[c.leaveType]?.label ?? c.leaveType}{" "}
                        {minutesToHHMM(c.startMinute)}–{minutesToHHMM(c.endMinute)}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {wouldExceed && (
              <div className="rounded-lg border border-red-200 dark:border-red-700/50 bg-red-100 dark:bg-red-900/25 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex gap-2">
                <svg className="h-4 w-4 flex-shrink-0 mt-px" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
                <div>
                  <div className="font-semibold">Melebihi kuota {LEAVE_COLORS[leaveType]?.label}</div>
                  <p className="mt-0.5">
                    Permintaan ini akan melebihi kuota {quota} hari tahun {targetYear}
                    {" — "}pastikan sudah disetujui oleh HR.
                  </p>
                </div>
              </div>
            )}

            {submitError && (
              <div className="rounded-lg border border-red-200 dark:border-red-700/50 bg-red-100 dark:bg-red-900/25 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {submitError}
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-1">
              {isEdit && onDelete ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  disabled={busy}
                  className="flex items-center gap-1.5 text-xs font-medium text-red-500 hover:text-red-700 disabled:opacity-50 transition-colors"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                  </svg>
                  {deleting ? "Menghapus…" : "Hapus"}
                </button>
              ) : <div />}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="h-9 rounded-lg px-4 text-sm font-medium disabled:opacity-50 transition-colors"
                  style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                  onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || !employeeId || !validTimeRange}
                  className="h-9 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-2 shadow-sm shadow-blue-200"
                >
                  {saving && (
                    <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                      <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                    </svg>
                  )}
                  {isEdit ? "Simpan" : "Buat"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {showDeleteConfirm && (
        <ConfirmDialog
          title="Hapus Izin"
          message="Yakin ingin menghapus record izin ini? Aksi ini tidak dapat dibatalkan."
          confirmLabel="Hapus"
          confirmVariant="danger"
          onConfirm={handleDeleteConfirm}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </>
  );
}
