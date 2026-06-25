"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import type { Employee } from "@/types";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Hash nama → warna HSL deterministik untuk avatar. */
function nameToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  const h = Math.abs(hash) % 360;
  return `hsl(${h}, 52%, 46%)`;
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none"
      style={{ width: size, height: size, fontSize: size * 0.36, background: nameToColor(name) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const active = status === "ACTIVE";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
      active
        ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300"
        : "bg-zinc-100 dark:bg-zinc-800/40 text-zinc-500 dark:text-zinc-400"
    }`}>
      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-zinc-400"}`} />
      {active ? "Active" : "Inactive"}
    </span>
  );
}

// ── Input style shared ────────────────────────────────────────────────────────

const fieldCls = "w-full rounded-lg border px-3 py-2 text-sm outline-none transition-colors focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 disabled:opacity-50";
const fieldStyle: React.CSSProperties = {
  background: "var(--input-bg)",
  borderColor: "var(--input-border)",
  color: "var(--input-text)",
};

const POSITION_ALL = "__ALL__";
const POSITION_NONE = "__NO_POSITION__";

function positionLabel(position: string): string {
  return position.trim() || "No Position";
}

function dateInputValue(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function compactDate(value?: string | null): string {
  const input = dateInputValue(value);
  if (!input) return "";
  const [year, month, day] = input.split("-");
  return `${day}.${month}.${year.slice(-2)}`;
}

function startDatePayload(value: string): string | null {
  return value ? `${value}T00:00:00.000Z` : null;
}

function joinDateTime(value?: string | null): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function compareByJoinDate(a: Employee, b: Employee): number {
  return joinDateTime(a.startDate) - joinDateTime(b.startDate)
    || a.name.localeCompare(b.name);
}

// ── Detail / Edit Panel ───────────────────────────────────────────────────────

function DetailPanel({
  employee,
  onSaved,
  onDeleted,
  onClose,
}: {
  employee: Employee | null; // null = new
  onSaved: (emp: Employee) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const isNew = !employee;
  const [name, setName]         = useState(employee?.name ?? "");
  const [position, setPosition] = useState(employee?.position ?? "");
  const [startDate, setStartDate] = useState(dateInputValue(employee?.startDate));
  const [status, setStatus]     = useState(employee?.status ?? "ACTIVE");
  const [saving, setSaving]     = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDel, setShowDel]   = useState(false);
  const [err, setErr]           = useState("");

  // Sync ke employee saat berubah (mis. klik row lain)
  useEffect(() => {
    setName(employee?.name ?? "");
    setPosition(employee?.position ?? "");
    setStartDate(dateInputValue(employee?.startDate));
    setStatus(employee?.status ?? "ACTIVE");
    setErr("");
  }, [employee]);

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaving(true); setErr("");
    try {
      if (isNew) {
        const res = await fetch("/api/employees", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), position: position.trim(), startDate: startDatePayload(startDate) }),
        });
        if (!res.ok) throw new Error();
        onSaved(await res.json());
      } else {
        const res = await fetch(`/api/employees/${employee.id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), position: position.trim(), startDate: startDatePayload(startDate), status }),
        });
        if (!res.ok) throw new Error();
        onSaved(await res.json());
      }
    } catch { setErr("Failed to save. Please try again."); }
    finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!employee || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/employees/${employee.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      onDeleted(employee.id);
    } catch { setErr("Failed to delete."); setDeleting(false); setShowDel(false); }
  };

  const busy = saving || deleting;

  return (
    <div className="flex h-full flex-col">
      {/* Panel header */}
      <div className="flex items-center justify-between px-5 py-4 border-b shrink-0" style={{ borderColor: "var(--border)" }}>
        <div>
          <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            {isNew ? "New Employee" : "Employee Details"}
          </h2>
          {!isNew && (
            <p className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
              ID: <span className="font-mono">{employee.id.slice(-8)}</span>
            </p>
          )}
        </div>
        <button onClick={onClose} className="rounded-md p-1.5 transition-colors"
          style={{ color: "var(--text-muted)" }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Avatar + name preview (edit mode) */}
      {!isNew && (
        <div className="flex items-center gap-3 px-5 py-4 border-b shrink-0" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-subtle)" }}>
          <Avatar name={name || employee.name} size={44} />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate" style={{ color: "var(--text-primary)" }}>{employee.name}</p>
            <p className="text-[11px] truncate mt-1" style={{ color: "var(--text-disabled)" }}>
              Date Join: {compactDate(employee.startDate) || "-"}
            </p>
            <p className="text-xs truncate mt-0.5" style={{ color: "var(--text-muted)" }}>{employee.position || "—"}</p>
          </div>
          <div className="ml-auto shrink-0"><StatusBadge status={employee.status} /></div>
        </div>
      )}

      {/* Form fields */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Full Name <span className="text-red-500">*</span>
          </label>
          <input value={name} onChange={e => setName(e.target.value)} disabled={busy}
            placeholder="e.g. Budi Santoso"
            onKeyDown={e => { if (e.key === "Enter") void handleSave(); }}
            className={fieldCls} style={fieldStyle} autoFocus={isNew}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Position</label>
          <input value={position} onChange={e => setPosition(e.target.value)} disabled={busy}
            placeholder="e.g. 3D Modeler"
            onKeyDown={e => { if (e.key === "Enter") void handleSave(); }}
            className={fieldCls} style={fieldStyle}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Date Join</label>
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} disabled={busy}
            className={fieldCls} style={fieldStyle}
          />
          {startDate && (
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              Format data: {compactDate(startDate)}
            </p>
          )}
        </div>
        {!isNew && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Status</label>
            <div className="flex gap-2">
              {["ACTIVE", "INACTIVE"].map((s) => (
                <button key={s} type="button" disabled={busy} onClick={() => setStatus(s)}
                  className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-all ${
                    status === s
                      ? s === "ACTIVE"
                        ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300"
                        : "border-zinc-400 bg-zinc-100 dark:bg-zinc-800/40 text-zinc-600 dark:text-zinc-300"
                      : "border-[var(--border)] text-[var(--text-muted)] bg-[var(--bg-elevated)]"
                  }`}
                >
                  {s === "ACTIVE" ? "Active" : "Inactive"}
                </button>
              ))}
            </div>
          </div>
        )}

        {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
      </div>

      {/* Footer actions */}
      <div className="shrink-0 border-t px-5 py-4 flex items-center justify-between gap-2" style={{ borderColor: "var(--border)" }}>
        {!isNew ? (
          <button onClick={() => setShowDel(true)} disabled={busy}
            className="flex items-center gap-1.5 text-xs font-medium text-red-500 hover:text-red-700 disabled:opacity-40 transition-colors"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
            </svg>
            {deleting ? "Deleting…" : "Delete"}
          </button>
        ) : <div />}
        <div className="flex gap-2">
          <button onClick={onClose} disabled={busy}
            className="rounded-lg px-4 py-2 text-xs font-medium transition-colors disabled:opacity-50"
            style={{ border: "1px solid var(--border)", color: "var(--text-secondary)", background: "var(--bg-elevated)" }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
          >Cancel</button>
          <button onClick={handleSave} disabled={busy || !name.trim()}
            className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40 transition-colors flex items-center gap-1.5"
          >
            {saving && <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25"/><path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75"/></svg>}
            {isNew ? "Create" : "Save changes"}
          </button>
        </div>
      </div>

      {showDel && (
        <ConfirmDialog title="Delete Employee"
          message={`Delete "${employee?.name}"? All their assignments will also be removed.`}
          confirmLabel="Delete" confirmVariant="danger"
          onConfirm={handleDelete} onCancel={() => setShowDel(false)}
        />
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState("");
  const [positionFilter, setPositionFilter]   = useState(POSITION_ALL);
  const [groupByPosition, setGroupByPosition] = useState(false);
  const [selected, setSelected]   = useState<Employee | null | "new">(null);

  const fetchAll = useCallback(async () => {
    try {
      const r = await fetch("/api/employees");
      if (!r.ok) throw new Error();
      setEmployees(await r.json());
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void fetchAll(); }, [fetchAll]);

  const positionOptions = useMemo(() => {
    const options = new Map<string, { value: string; label: string; count: number }>();

    for (const employee of employees) {
      const trimmed = employee.position?.trim() ?? "";
      const value = trimmed ? trimmed.toLowerCase() : POSITION_NONE;
      const existing = options.get(value);

      if (existing) {
        existing.count += 1;
      } else {
        options.set(value, {
          value,
          label: positionLabel(trimmed),
          count: 1,
        });
      }
    }

    return [...options.values()].sort((a, b) => (
      a.value === POSITION_NONE ? 1 : b.value === POSITION_NONE ? -1 : a.label.localeCompare(b.label)
    ));
  }, [employees]);

  const filtered = employees.filter((e) => {
      const employeePosition = e.position?.trim() ?? "";
      const employeePositionValue = employeePosition ? employeePosition.toLowerCase() : POSITION_NONE;
      if (positionFilter !== POSITION_ALL && employeePositionValue !== positionFilter) return false;

      const q = search.trim().toLowerCase();
      if (!q) return true;

      return e.name.toLowerCase().includes(q) || e.position.toLowerCase().includes(q);
    })
    .sort(compareByJoinDate);

  // Group by position
  const groups: { label: string; items: Employee[] }[] = groupByPosition
    ? (() => {
        const map = new Map<string, Employee[]>();
        for (const e of filtered) {
          const key = positionLabel(e.position ?? "");
          if (!map.has(key)) map.set(key, []);
          map.get(key)!.push(e);
        }
        return [...map.entries()]
          .sort(([a], [b]) => a === "No Position" ? 1 : b === "No Position" ? -1 : a.localeCompare(b))
          .map(([label, items]) => ({ label, items }));
      })()
    : [{ label: "", items: filtered }];

  const filtersActive = Boolean(search.trim() || positionFilter !== POSITION_ALL);

  const handleSaved = (emp: Employee) => {
    setEmployees((prev) => {
      const idx = prev.findIndex((e) => e.id === emp.id);
      return idx >= 0 ? prev.map((e) => e.id === emp.id ? emp : e) : [...prev, emp];
    });
    setSelected(null);
  };

  const handleDeleted = (id: string) => {
    setEmployees((prev) => prev.filter((e) => e.id !== id));
    setSelected(null);
  };

  const panelOpen = selected !== null;

  if (loading) {
    return (
      <div className="flex h-full flex-col">
        <div className="shrink-0 px-5 py-3 border-b flex items-center gap-3" style={{ background: "var(--bg-sidebar)", borderColor: "var(--border)" }}>
          <div className="h-5 w-28 animate-pulse rounded" style={{ background: "var(--bg-muted)" }} />
          <div className="ml-auto h-7 w-28 animate-pulse rounded" style={{ background: "var(--bg-muted)" }} />
        </div>
        <div className="flex-1 p-5 space-y-2">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg px-4 py-3 animate-pulse" style={{ background: "var(--bg-subtle)" }}>
              <div className="h-8 w-8 rounded-full shrink-0" style={{ background: "var(--bg-muted)" }} />
              <div className="space-y-1.5 flex-1">
                <div className="h-3 w-36 rounded" style={{ background: "var(--bg-muted)" }} />
                <div className="h-2.5 w-24 rounded" style={{ background: "var(--bg-muted)" }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* ── Left: List panel ── */}
      <div className={`flex flex-col border-r transition-all duration-200 ${panelOpen ? "w-[340px] shrink-0" : "flex-1"}`}
        style={{ borderColor: "var(--border)", background: "var(--bg-page)" }}
      >
        {/* Topbar */}
        <header className="shrink-0 border-b px-4 py-3 space-y-2.5" style={{ background: "var(--bg-sidebar)", borderColor: "var(--border)" }}>
          {/* Title row */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Employees</h1>
              <span className="rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums"
                style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}>
                {filtered.length}{filtered.length !== employees.length && `/${employees.length}`}
              </span>
            </div>
            <button
              onClick={() => setSelected("new")}
              className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              Add
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <svg className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5"
              style={{ color: "var(--text-muted)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search name or position…"
              className="w-full rounded-md pl-8 pr-3 py-1.5 text-xs outline-none focus:ring-1 focus:ring-blue-500 transition-colors"
              style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)", color: "var(--input-text)" }}
            />
          </div>

          <div className="relative">
            <svg className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5"
              style={{ color: "var(--text-muted)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5h18M6.75 12h10.5M10.5 16.5h3" />
            </svg>
            <select value={positionFilter} onChange={e => setPositionFilter(e.target.value)}
              className="h-8 w-full rounded-md pl-8 pr-8 text-[11px] outline-none transition-colors focus:ring-1 focus:ring-blue-500"
              style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)", color: "var(--input-text)" }}
            >
              <option value={POSITION_ALL}>All positions</option>
              {positionOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} ({option.count})
                </option>
              ))}
            </select>
          </div>

          {/* Toolbar toggles */}
          {/* Toolbar: view mode + reset filters */}
          <div className="flex items-center justify-between gap-2">
            {/* List / Group segmented control */}
            <div className="flex gap-0.5 rounded-lg p-0.5" style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)" }}>
              {([
                { val: false, label: "List",  icon: "M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zM3.75 12h.007v.008H3.75V12zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm-.375 5.25h.007v.008H3.75v-.008zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" },
                { val: true,  label: "Group", icon: "M2.25 7.125C2.25 6.504 2.754 6 3.375 6h6c.621 0 1.125.504 1.125 1.125v3.75c0 .621-.504 1.125-1.125 1.125h-6a1.125 1.125 0 01-1.125-1.125v-3.75zM14.25 8.625c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v8.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 01-1.125-1.125v-8.25zM3.75 16.125c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v2.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 01-1.125-1.125v-2.25z" },
              ] as const).map(({ val, label, icon }) => (
                <button key={label} onClick={() => setGroupByPosition(val)}
                  className="flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-medium transition-all whitespace-nowrap"
                  style={groupByPosition === val
                    ? { background: "var(--bg-elevated)", color: "var(--text-primary)", boxShadow: "0 1px 2px rgba(0,0,0,0.1)" }
                    : { color: "var(--text-muted)" }}
                  onMouseEnter={e => { if (groupByPosition !== val) (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
                  onMouseLeave={e => { if (groupByPosition !== val) (e.currentTarget as HTMLButtonElement).style.color = ""; }}
                >
                  <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
                  </svg>
                  {label}
                </button>
              ))}
            </div>

            {/* Reset filters */}
            {filtersActive && (
              <button
                onClick={() => { setSearch(""); setPositionFilter(POSITION_ALL); }}
                title="Reset filters"
                className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                style={{ color: "var(--text-secondary)", background: "var(--bg-muted)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-muted)"; }}
              >
                <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
                <span>Reset</span>
              </button>
            )}
          </div>
        </header>

        {/* Employee list */}
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-2">
              <svg className="h-8 w-8 opacity-20" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" style={{ color: "var(--text-muted)" }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
              </svg>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {filtersActive ? "No employees match the current filters" : "No employees yet"}
              </p>
            </div>
          ) : (
            groups.map(({ label, items }) => (
              <div key={label || "_flat"}>
                {/* Group section header */}
                {groupByPosition && (
                  <div className="sticky top-0 z-10 flex items-center gap-2 px-4 py-1.5 border-b"
                    style={{ background: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}>
                    <span className="text-[10px] font-semibold uppercase tracking-widest truncate"
                      style={{ color: "var(--text-muted)" }}>
                      {label}
                    </span>
                    <span className="ml-auto text-[10px] tabular-nums shrink-0" style={{ color: "var(--text-disabled)" }}>
                      {items.length}
                    </span>
                  </div>
                )}
                {/* Rows */}
                {items.map((emp) => {
                  const isSelected = selected !== "new" && (selected as Employee | null)?.id === emp.id;
                  const isInactive = emp.status !== "ACTIVE";
                  return (
                    <button key={emp.id} onClick={() => setSelected(emp)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors"
                      style={{
                        background: isSelected ? "var(--nav-active-bg)" : "transparent",
                        borderLeft: isSelected ? "2px solid #3b82f6" : "2px solid transparent",
                        opacity: isInactive ? 0.6 : 1,
                      }}
                      onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                      onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLButtonElement).style.background = "transparent"; }}
                    >
                      <Avatar name={emp.name} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate" style={{ color: isSelected ? "var(--nav-active-text)" : "var(--text-primary)" }}>
                          {emp.name}
                        </p>
                        {!groupByPosition && (
                          <p className="text-[11px] truncate mt-0.5" style={{ color: "var(--text-muted)" }}>
                            {emp.position || <span className="italic">No position</span>}
                          </p>
                        )}
                      </div>
                      {isInactive && (
                        <span className="shrink-0 text-[10px] rounded-full px-1.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-400">
                          Inactive
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>

      {/* ── Right: Detail / Edit panel ── */}
      {panelOpen && (
        <div className="flex-1 min-w-0 overflow-hidden" style={{ background: "var(--bg-elevated)" }}>
          <DetailPanel
            employee={selected === "new" ? null : selected}
            onSaved={handleSaved}
            onDeleted={handleDeleted}
            onClose={() => setSelected(null)}
          />
        </div>
      )}

      {/* ── Empty state (no selection) ── */}
      {!panelOpen && employees.length > 0 && (
        <div className="hidden lg:flex flex-1 items-center justify-center" style={{ background: "var(--bg-page)" }}>
          <div className="text-center">
            <svg className="mx-auto h-10 w-10 mb-3 opacity-20" fill="none" viewBox="0 0 24 24" strokeWidth={1.2} stroke="currentColor" style={{ color: "var(--text-muted)" }}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>Select an employee to view details</p>
          </div>
        </div>
      )}
    </div>
  );
}
