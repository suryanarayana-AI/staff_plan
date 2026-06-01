"use client";

import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import DataTable, { type DTColumn, type SortState } from "@/components/DataTable";
import type { Employee } from "@/types";

const inputStyle: React.CSSProperties = {
  background: "var(--input-bg)",
  border: "1px solid var(--input-border)",
  color: "var(--input-text)",
  borderRadius: "0.375rem",
  padding: "0.5rem 0.75rem",
  fontSize: "0.875rem",
  flex: 1,
};
const inputFocusCls = "focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 disabled:opacity-50 transition-colors";

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState("");
  const [showForm, setShowForm]   = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName]           = useState("");
  const [position, setPosition]   = useState("");
  const [saving, setSaving]       = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [empSort, setEmpSort] = useState<SortState>(null);

  useEffect(() => {
    fetch("/api/employees")
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setEmployees)
      .catch(() => setError("Failed to load employees."))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaving(true); setError("");
    try {
      if (editingId) {
        const res = await fetch(`/api/employees/${editingId}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, position }),
        });
        if (!res.ok) throw new Error();
        const updated = await res.json();
        setEmployees(employees.map((e) => (e.id === updated.id ? updated : e)));
      } else {
        const res = await fetch("/api/employees", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, position, order: employees.length }),
        });
        if (!res.ok) throw new Error();
        const created = await res.json();
        setEmployees([...employees, created]);
      }
      setName(""); setPosition(""); setEditingId(null); setShowForm(false);
    } catch {
      setError("Failed to save employee. Please try again.");
    } finally { setSaving(false); }
  };

  const handleEdit = (emp: Employee) => {
    setEditingId(emp.id); setName(emp.name); setPosition(emp.position); setShowForm(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setError("");
    try {
      const res = await fetch(`/api/employees/${deleteTarget}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setEmployees(employees.filter((e) => e.id !== deleteTarget));
    } catch { setError("Failed to delete employee."); }
    setDeleteTarget(null);
  };

  if (loading) {
    return (
      <div className="p-6">
        <h1 className="mb-6 text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Employees</h1>
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg" style={{ background: "var(--bg-subtle)" }} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Employees</h1>
        <button
          onClick={() => { setEditingId(null); setName(""); setPosition(""); setShowForm(true); }}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Add Employee
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showForm && (
        <div className="mb-6 rounded-lg p-4" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
          <h3 className="mb-3 text-sm font-semibold" style={{ color: "var(--text-secondary)" }}>
            {editingId ? "Edit Employee" : "New Employee"}
          </h3>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              value={name} onChange={(e) => setName(e.target.value)}
              placeholder="Name" disabled={saving}
              className={inputFocusCls} style={inputStyle}
            />
            <input
              value={position} onChange={(e) => setPosition(e.target.value)}
              placeholder="Position" disabled={saving}
              className={inputFocusCls} style={inputStyle}
            />
            <div className="flex gap-2">
              <button
                onClick={handleSave} disabled={saving || !name.trim()}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                {saving && (
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                    <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                  </svg>
                )}
                {editingId ? "Update" : "Add"}
              </button>
              <button
                onClick={() => setShowForm(false)} disabled={saving}
                className="rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50 transition-colors"
                style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg overflow-x-auto" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
        <DataTable<Employee>
          data={employees}
          rowKey={(e) => e.id}
          sort={empSort}
          onSortChange={setEmpSort}
          emptyState={
            <div className="px-4 py-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              No employees yet. Click &quot;Add Employee&quot; to get started.
            </div>
          }
          columns={[
            { id: "no", header: "NO", align: "center", width: 72, sortable: true, sortValue: (e) => e.order,
              cell: (e) => <span className="text-sm tabular-nums" style={{ color: "var(--text-muted)" }}>{e.order + 1}</span> },
            { id: "name", header: "Name", sortable: true, sortValue: (e) => e.name,
              cell: (e) => <span className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>{e.name}</span> },
            { id: "position", header: "Position", sortable: true, sortValue: (e) => e.position,
              cell: (e) => <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{e.position || "-"}</span> },
            { id: "status", header: "Status", sortable: true, sortValue: (e) => e.status,
              cell: (e) => (
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                  e.status === "ACTIVE"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300"
                }`}>{e.status}</span>
              ) },
            { id: "actions", header: "Actions", align: "right", width: 140,
              cell: (e) => (
                <span onClick={(ev) => ev.stopPropagation()}>
                  <button onClick={() => handleEdit(e)} className="mr-2 text-sm text-[#f5a524] hover:brightness-110 transition-colors">Edit</button>
                  <button onClick={() => setDeleteTarget(e.id)} className="text-sm text-red-600 dark:text-red-400 hover:brightness-110 transition-colors">Delete</button>
                </span>
              ) },
          ] satisfies DTColumn<Employee>[]}
        />
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="Delete Employee"
          message="Are you sure you want to delete this employee? All their assignments will also be removed."
          confirmLabel="Delete" confirmVariant="danger"
          onConfirm={handleDeleteConfirm} onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
