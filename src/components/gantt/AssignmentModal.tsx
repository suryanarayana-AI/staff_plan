"use client";

import { useState, useEffect, useRef } from "react";
import { format } from "date-fns";
import ConfirmDialog from "@/components/ConfirmDialog";
import type { Employee, Project, AssignmentWithRelations, DeadlineMark } from "@/types";

type Props = {
  assignment: AssignmentWithRelations | null;
  employees: Employee[];
  projects: Project[];
  prefilledEmployeeId: string;
  prefilledStartDate: Date | null;
  onSave: (data: { employeeId: string; projectId: string | null; type: string; startDate: string; endDate: string; notes: string; deadlineMark: DeadlineMark }) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onClose: () => void;
};

const ASSIGNMENT_TYPES = [
  {
    value: "PROJECT", label: "Project",
    icon: <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" /></svg>,
    activeStyle: { borderColor: "#3b82f6", background: "#eff6ff", color: "#1d4ed8" } as React.CSSProperties,
  },
  {
    value: "TRAINING", label: "Training",
    icon: <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 11.55A5.981 5.981 0 006.75 15.75v-1.5" /></svg>,
    activeStyle: { borderColor: "#f59e0b", background: "#fffbeb", color: "#92400e" } as React.CSSProperties,
  },
  {
    value: "PROJEKTPLANUNG", label: "Projektplanung",
    icon: <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" /></svg>,
    activeStyle: { borderColor: "#818cf8", background: "#eef2ff", color: "#3730a3" } as React.CSSProperties,
  },
] as const;

const DEADLINE_MARKS: { value: DeadlineMark; label: string; color: string }[] = [
  { value: "", label: "No mark", color: "transparent" },
  { value: "ON_TIME", label: "Tepat waktu (Sesuai tanggal Send)", color: "#059669" },
  { value: "LATE_SEND", label: "Melewati tanggal Send", color: "#F59E0B" },
  { value: "OVER_CUSTOMER", label: "Melewati tanggal To Customer", color: "#EF4444" },
];

// Shared input style using CSS variables
const inputStyle: React.CSSProperties = {
  background: "var(--input-bg)",
  border: "1px solid var(--input-border)",
  color: "var(--input-text)",
  width: "100%",
  borderRadius: "0.5rem",
  padding: "0.5rem 0.75rem",
  fontSize: "0.875rem",
  outline: "none",
  transition: "border-color 0.15s",
};
const inputCls = "focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-colors disabled:opacity-50";

function projectDisplayName(project: Project): string {
  return project.planningLabel || [project.coordinator, project.code, project.name].filter(Boolean).join(" - ");
}

export default function AssignmentModal({
  assignment, employees, projects, prefilledEmployeeId, prefilledStartDate,
  onSave, onDelete, onClose,
}: Props) {
  const isEdit = !!assignment;
  const dialogRef = useRef<HTMLDivElement>(null);
  const projectDropdownRef = useRef<HTMLDivElement>(null);

  const [employeeId, setEmployeeId] = useState(assignment?.employeeId || prefilledEmployeeId || "");
  const [type, setType] = useState(assignment?.type || "PROJECT");
  const [projectId, setProjectId] = useState(assignment?.projectId || "");
  const [startDate, setStartDate] = useState(
    assignment ? format(new Date(assignment.startDate), "yyyy-MM-dd")
    : prefilledStartDate ? format(prefilledStartDate, "yyyy-MM-dd")
    : format(new Date(), "yyyy-MM-dd")
  );
  const [endDate, setEndDate] = useState(
    assignment ? format(new Date(assignment.endDate), "yyyy-MM-dd")
    : prefilledStartDate ? format(new Date(prefilledStartDate.getTime() + 6 * 86400000), "yyyy-MM-dd")
    : format(new Date(Date.now() + 6 * 86400000), "yyyy-MM-dd")
  );
  const [deadlineMark, setDeadlineMark] = useState<DeadlineMark>(assignment?.deadlineMark || "");
  const [notes, setNotes] = useState(assignment?.notes || "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (showDeleteConfirm) setShowDeleteConfirm(false);
        else onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const els = dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
        const first = els[0], last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose, showDeleteConfirm]);

  useEffect(() => {
    if (!projectMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (projectDropdownRef.current && !projectDropdownRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [projectMenuOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSave({ employeeId, projectId: type === "PROJECT" ? projectId || null : null, type, startDate: new Date(startDate).toISOString(), endDate: new Date(endDate).toISOString(), notes, deadlineMark });
    } finally { setSaving(false); }
  };

  const handleDeleteConfirm = async () => {
    if (!onDelete || !assignment || deleting) return;
    setDeleting(true); setShowDeleteConfirm(false);
    try { await onDelete(assignment.id); } finally { setDeleting(false); }
  };

  const busy = saving || deleting;
  const durationDays = startDate && endDate ? Math.max(1, Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000) + 1) : 1;
  const selectedType = ASSIGNMENT_TYPES.find((t) => t.value === type);
  const projectOptions = assignment?.project && !projects.some((p) => p.id === assignment.project?.id)
    ? [assignment.project, ...projects]
    : projects;
  const activeProjectOptions = projectOptions.filter((p) => p.status === "ACTIVE" || p.id === assignment?.projectId);
  const selectedProject = projectOptions.find((p) => p.id === projectId);

  const labelStyle: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.75rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="modal-title"
          className="w-full max-w-lg rounded-2xl shadow-2xl mx-4"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
            <div className="flex items-center gap-2.5">
              {selectedType && (
                <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                  type === "PROJECT" ? "bg-blue-100 text-blue-600" : type === "TRAINING" ? "bg-amber-100 text-amber-600" : "bg-indigo-100 text-indigo-600"
                }`}>{selectedType.icon}</span>
              )}
              <div>
                <h3 id="modal-title" className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                  {isEdit ? "Edit Assignment" : "New Assignment"}
                </h3>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {isEdit ? "Update assignment details" : "Fill in the details below"}
                </p>
              </div>
            </div>
            <button onClick={onClose} disabled={busy}
              className="flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-50 transition-colors"
              style={{ color: "var(--text-muted)" }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {/* Employee */}
            <div>
              <label className="mb-1.5 block" style={labelStyle}>Employee</label>
              <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required disabled={busy} className={inputCls} style={inputStyle}>
                <option value="">Select employee…</option>
                {employees.filter((e) => e.status === "ACTIVE").map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>

            {/* Type */}
            <div>
              <label className="mb-1.5 block" style={labelStyle}>Type</label>
              <div className="grid grid-cols-3 gap-1.5">
                {ASSIGNMENT_TYPES.map((t) => (
                  <button key={t.value} type="button" disabled={busy} onClick={() => setType(t.value)}
                    className="flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-2.5 text-center transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    style={type === t.value ? t.activeStyle : { borderColor: "var(--border)", color: "var(--text-secondary)", background: "var(--bg-elevated)" }}
                  >
                    <span className="flex-shrink-0">{t.icon}</span>
                    <span className="text-[10px] font-semibold leading-tight">{t.label}</span>
                  </button>
                ))}
              </div>
              {isEdit && type === "DAY_OFF" && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  <svg className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
                  <div className="leading-snug"><div className="font-semibold">Type lama: &quot;Day Off&quot;</div><div className="text-amber-700">Untuk entri baru, gunakan menu <strong>Izin / Leave</strong>.</div></div>
                </div>
              )}
            </div>

            {/* Project */}
            {type === "PROJECT" && (
              <div>
                <label className="mb-1.5 block" style={labelStyle}>Project</label>
                <div ref={projectDropdownRef} className="relative">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setProjectMenuOpen((open) => !open)}
                    className={`${inputCls} flex min-h-12 w-full items-center gap-2 pr-9 text-left disabled:opacity-50`}
                    style={{ ...inputStyle, padding: "0.55rem 2.25rem 0.55rem 0.75rem" }}
                  >
                    {selectedProject ? (
                      <>
                        <span
                          className="h-2.5 w-2.5 flex-shrink-0 rounded-full border border-white/50"
                          style={{ backgroundColor: selectedProject.color }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug break-words" style={{ color: "var(--input-text)" }}>
                            {projectDisplayName(selectedProject)}
                          </span>
                          {!selectedProject.planningLabel && selectedProject.location && (
                            <span className="mt-0.5 block text-xs leading-snug break-words" style={{ color: "var(--text-muted)" }}>
                              {selectedProject.location}
                            </span>
                          )}
                        </span>
                      </>
                    ) : (
                      <span className="text-sm" style={{ color: "var(--text-muted)" }}>Select project...</span>
                    )}
                    <svg
                      className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 transition-transform ${projectMenuOpen ? "rotate-180" : ""}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      strokeWidth={2}
                      stroke="currentColor"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                    </svg>
                  </button>

                  {projectMenuOpen && (
                    <div
                      className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg py-1 shadow-xl"
                      style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
                    >
                      <button
                        type="button"
                        className="flex w-full px-3 py-2 text-left text-sm transition-colors"
                        style={{ color: "var(--text-muted)" }}
                        onClick={() => { setProjectId(""); setProjectMenuOpen(false); }}
                      >
                        Select project...
                      </button>
                      {activeProjectOptions.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors"
                          style={{
                            background: p.id === projectId ? "var(--nav-active-bg)" : "transparent",
                            color: "var(--text-primary)",
                          }}
                          onMouseEnter={(e) => { if (p.id !== projectId) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                          onMouseLeave={(e) => { if (p.id !== projectId) (e.currentTarget as HTMLButtonElement).style.background = "transparent"; }}
                          onClick={() => { setProjectId(p.id); setProjectMenuOpen(false); }}
                        >
                          <span className="mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full border border-white/50" style={{ backgroundColor: p.color }} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold leading-snug break-words">{projectDisplayName(p)}</span>
                            {!p.planningLabel && p.location && (
                              <span className="mt-0.5 block text-xs leading-snug break-words" style={{ color: "var(--text-muted)" }}>
                                {p.location}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Dates */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label style={labelStyle}>Date Range</label>
                <span className="text-xs font-medium text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                  {durationDays} {durationDays === 1 ? "day" : "days"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: "Start", value: startDate, onChange: (v: string) => setStartDate(v), min: undefined },
                  { label: "End", value: endDate, onChange: (v: string) => setEndDate(v), min: startDate },
                ].map(({ label, value, onChange, min }) => (
                  <div key={label}>
                    <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>{label}</label>
                    <input type="date" value={value} onChange={(e) => onChange(e.target.value)} required disabled={busy} min={min} className={inputCls} style={inputStyle} />
                  </div>
                ))}
              </div>
            </div>

            {/* Mark */}
            <div>
              <label className="mb-1.5 block" style={labelStyle}>Mark</label>
              <div className="flex items-center gap-2">
                <select
                  value={deadlineMark}
                  onChange={(e) => setDeadlineMark(e.target.value as DeadlineMark)}
                  disabled={busy}
                  className={inputCls}
                  style={inputStyle}
                >
                  {DEADLINE_MARKS.map((mark) => (
                    <option key={mark.value || "NONE"} value={mark.value}>{mark.label}</option>
                  ))}
                </select>
                {deadlineMark && (
                  <span
                    className="flex h-9 w-11 flex-shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      borderColor: DEADLINE_MARKS.find((m) => m.value === deadlineMark)?.color,
                      color: DEADLINE_MARKS.find((m) => m.value === deadlineMark)?.color,
                    }}
                    title="Tanda akan tampil 1 hari di ujung kanan assignment"
                  >
                    <svg className="h-5 w-8" viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                      <path d="M2 22L38 2" />
                      <path d="M2 2L38 22" />
                    </svg>
                  </span>
                )}
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="mb-1.5 block" style={labelStyle}>
                Notes <span className="font-normal normal-case" style={{ color: "var(--text-muted)" }}>(optional)</span>
              </label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} disabled={busy} placeholder="Add a note…" className={`${inputCls} resize-none`} style={inputStyle} />
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between pt-1">
              {isEdit && onDelete ? (
                <button type="button" onClick={() => setShowDeleteConfirm(true)} disabled={busy}
                  className="flex items-center gap-1.5 text-xs font-medium text-red-500 hover:text-red-700 disabled:opacity-50 transition-colors"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" /></svg>
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              ) : <div />}
              <div className="flex gap-2">
                <button type="button" onClick={onClose} disabled={busy}
                  className="h-9 rounded-lg px-4 text-sm font-medium disabled:opacity-50 transition-colors"
                  style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                  onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
                >
                  Cancel
                </button>
                <button type="submit" disabled={busy}
                  className="h-9 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-2 shadow-sm shadow-blue-200"
                >
                  {saving && <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" /><path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" /></svg>}
                  {isEdit ? "Update" : "Create"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
      {showDeleteConfirm && (
        <ConfirmDialog title="Delete Assignment" message="Are you sure you want to delete this assignment? This action cannot be undone." confirmLabel="Delete" confirmVariant="danger" onConfirm={handleDeleteConfirm} onCancel={() => setShowDeleteConfirm(false)} />
      )}
    </>
  );
}
