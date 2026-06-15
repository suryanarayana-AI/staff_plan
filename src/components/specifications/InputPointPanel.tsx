"use client";

import { useMemo, useState } from "react";
import type { Employee, EmployeeSkillRating, Skill } from "@/types";
import {
  type CellKey,
  type DirtyEntry,
  type GroupDef,
  LABEL_COLORS,
  RATING_COLORS,
  getCellValue,
} from "@/lib/matrix-utils";

type PointValue = "1" | "2" | "3" | "4" | "5" | "M" | "W";

export type BulkPointResult = {
  id?: string;
  employeeId: string;
  skillId: string;
  rating: number;
  ratingLabel: string;
};

type Props = {
  groups: GroupDef[];
  employees: Employee[];
  skills: Skill[];
  skillIdMap: Map<string, string>;
  ratings: Map<CellKey, EmployeeSkillRating>;
  dirty: Map<CellKey, DirtyEntry>;
  onSaved: (items: BulkPointResult[]) => void;
};

const POINT_VALUES: PointValue[] = ["1", "2", "3", "4", "5", "M", "W"];

function pointColor(point: PointValue) {
  if (point === "M" || point === "W") return LABEL_COLORS[point];
  return RATING_COLORS[Number(point)];
}

function displayPoint(rating: number, label: string) {
  return label || (rating > 0 ? String(rating) : "-");
}

export default function InputPointPanel({
  groups,
  employees,
  skills,
  skillIdMap,
  ratings,
  dirty,
  onSaved,
}: Props) {
  const [selectedGroupName, setSelectedGroupName] = useState("");
  const [selectedSubKey, setSelectedSubKey] = useState("");
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [selectedPoint, setSelectedPoint] = useState<PointValue | null>(null);
  const [staffQuery, setStaffQuery] = useState("");
  const [staffDropdownOpen, setStaffDropdownOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const selectedGroup = useMemo(
    () => groups.find((group) => group.group === selectedGroupName) ?? null,
    [groups, selectedGroupName],
  );

  const subOptions = selectedGroup?.cols.map((col, index) => ({
    key: `${col.skillName}:${index}`,
    label: col.subLabel,
    skillName: col.skillName,
  })) ?? [];

  const selectedSkill = useMemo(
    () => skills.find((skill) => skill.id === selectedSkillId) ?? null,
    [selectedSkillId, skills],
  );

  const selectedColumn = useMemo(() => {
    if (!selectedSkill) return null;
    return groups.flatMap((group) => group.cols).find((col) => col.skillName === selectedSkill.name) ?? null;
  }, [groups, selectedSkill]);

  const filteredEmployees = useMemo(() => {
    const query = staffQuery.trim().toLowerCase();
    if (!query) return employees;
    return employees.filter((employee) => (
      employee.name.toLowerCase().includes(query) ||
      employee.position.toLowerCase().includes(query)
    ));
  }, [employees, staffQuery]);

  const selectedEmployeeSummary = useMemo(() => {
    if (selectedEmployeeIds.length === 0) return "Pilih staff";
    const names = employees
      .filter((employee) => selectedEmployeeIds.includes(employee.id))
      .map((employee) => employee.name);
    if (names.length <= 2) return names.join(", ");
    return `${names.slice(0, 2).join(", ")} +${names.length - 2} staff`;
  }, [employees, selectedEmployeeIds]);

  const previewRows = useMemo(() => {
    if (!selectedColumn || !selectedSkill || !selectedPoint) return [];
    return employees
      .filter((employee) => selectedEmployeeIds.includes(employee.id))
      .map((employee) => {
        const oldValue = getCellValue(employee.id, selectedColumn.skillName, skillIdMap, ratings, dirty);
        return {
          employee,
          oldDisplay: oldValue.display || "-",
          newDisplay: selectedPoint,
        };
      });
  }, [dirty, employees, ratings, selectedColumn, selectedEmployeeIds, selectedPoint, selectedSkill, skillIdMap]);

  const canSave = Boolean(selectedGroup && selectedSkillId && selectedEmployeeIds.length > 0 && selectedPoint);

  function resetChildSelection(nextGroupName: string) {
    setSelectedGroupName(nextGroupName);
    const nextGroup = groups.find((group) => group.group === nextGroupName);
    const onlyColumn = nextGroup?.cols.length === 1 ? nextGroup.cols[0] : null;
    setSelectedSubKey(onlyColumn ? `${onlyColumn.skillName}:0` : "");
    setSelectedSkillId(onlyColumn ? skillIdMap.get(onlyColumn.skillName) ?? "" : "");
    setError("");
  }

  function handleSubCategoryChange(nextSubKey: string) {
    setSelectedSubKey(nextSubKey);
    const nextSub = subOptions.find((option) => option.key === nextSubKey);
    const nextSkillId = nextSub ? skillIdMap.get(nextSub.skillName) ?? "" : "";
    setSelectedSkillId(nextSkillId);
    setError("");
  }

  function toggleEmployee(employeeId: string) {
    setSelectedEmployeeIds([employeeId]);
    setStaffDropdownOpen(false);
    setStaffQuery("");
    setError("");
  }

  async function handleSave() {
    if (!canSave || !selectedPoint) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/employee-skills/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          skillId: selectedSkillId,
          employeeIds: selectedEmployeeIds,
          value: selectedPoint,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || "Gagal menyimpan point.");
      onSaved(Array.isArray(payload.items) ? payload.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan point.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid h-full min-h-0 gap-3 p-4 lg:grid-cols-[1.1fr_1fr]">
      <div className="flex min-h-0 flex-col gap-2">
      <section className="rounded-lg border-theme surface">
        <div className="space-y-3 px-3 py-3">
          <label className="block text-xs font-medium text-secondary" htmlFor="input-point-category">
            Specialist Category
          </label>
          <select
            id="input-point-category"
            value={selectedGroupName}
            onChange={(event) => resetChildSelection(event.target.value)}
            className="w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
            style={{ border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }}
          >
            <option value="">Pilih category</option>
            {groups.map((group) => (
              <option key={group.group} value={group.group}>
                {group.group}{group.tag ? ` [${group.tag}]` : ""}
              </option>
            ))}
          </select>

          <label className="block text-xs font-medium text-secondary" htmlFor="input-point-subcategory">
            Specialist Group/Sub Category
          </label>
          <select
            id="input-point-subcategory"
            value={selectedSubKey}
            onChange={(event) => handleSubCategoryChange(event.target.value)}
            disabled={!selectedGroup}
            className="w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
            style={{ border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }}
          >
            <option value="">Pilih sub category</option>
            {subOptions.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>

        </div>
      </section>

      <section className="rounded-lg border-theme surface">
        <div className="px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-secondary" htmlFor="input-point-staff-dropdown">
              Nama Staff
            </label>
            <button
              type="button"
              onClick={() => {
                setSelectedEmployeeIds([]);
                setError("");
              }}
              disabled={selectedEmployeeIds.length === 0}
              className="text-[11px] font-medium text-muted disabled:opacity-40"
            >
              Clear
            </button>
          </div>
          <div
            className="mt-1 flex items-center rounded-md focus-within:ring-1 focus-within:ring-blue-500"
            style={{ border: "1px solid var(--input-border)", background: "var(--input-bg)" }}
          >
            <input
              id="input-point-staff-dropdown"
              value={staffDropdownOpen ? staffQuery : selectedEmployeeIds.length > 0 ? selectedEmployeeSummary : ""}
              onFocus={() => {
                setStaffDropdownOpen(true);
                setStaffQuery("");
              }}
              onChange={(event) => {
                setStaffDropdownOpen(true);
                setStaffQuery(event.target.value);
              }}
              placeholder="Pilih / cari staff"
              className="min-w-0 flex-1 rounded-l-md border-0 bg-transparent px-3 py-2 text-sm focus:outline-none"
              style={{
                color: staffDropdownOpen || selectedEmployeeIds.length > 0 ? "var(--input-text)" : "var(--text-muted)",
              }}
            />
            <button
              type="button"
              onClick={() => {
                setStaffDropdownOpen((value) => !value);
                setStaffQuery("");
              }}
              className="flex h-9 w-10 shrink-0 items-center justify-center rounded-r-md"
              aria-expanded={staffDropdownOpen}
              aria-label="Buka pilihan staff"
              style={{ color: "var(--text-muted)" }}
            >
              <svg
                className={`h-4 w-4 transition-transform ${staffDropdownOpen ? "rotate-180" : ""}`}
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </button>
          </div>

          {staffDropdownOpen && (
            <div
              className="mt-2 rounded-md p-2"
              style={{ border: "1px solid var(--border)", background: "var(--bg-elevated)" }}
            >
              <div className="max-h-56 overflow-y-auto pr-1">
                {filteredEmployees.map((employee) => {
                  const selected = selectedEmployeeIds.includes(employee.id);
                  return (
                    <button
                      key={employee.id}
                      type="button"
                      onClick={() => toggleEmployee(employee.id)}
                      className="mb-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors"
                      style={{ border: "1px solid var(--border-subtle)", background: selected ? "var(--nav-active-bg)" : "var(--bg-subtle)" }}
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                        style={{ background: selected ? "#2563eb" : "var(--bg-muted)", color: selected ? "#fff" : "var(--text-muted)" }}
                      >
                        {selected ? "✓" : employee.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-primary">{employee.name}</span>
                        <span className="block truncate text-[10px] text-muted">{employee.position || "-"}</span>
                      </span>
                    </button>
                  );
                })}
                {filteredEmployees.length === 0 && (
                  <div className="rounded-md px-3 py-4 text-center text-xs text-muted surface-subtle">
                    Staff tidak ditemukan.
                  </div>
                )}
              </div>
            </div>
          )}
          <div className="mt-1.5 text-[11px] text-muted">{selectedEmployeeIds.length} staff dipilih</div>
        </div>
      </section>

      <section className="rounded-lg border-theme surface">
        <div className="px-3 py-3">
          <label className="block text-xs font-medium text-secondary" htmlFor="input-point-value">
            Point
          </label>
          <select
            id="input-point-value"
            value={selectedPoint ?? ""}
            onChange={(event) => {
              setSelectedPoint(event.target.value ? event.target.value as PointValue : null);
              setError("");
            }}
            className="mt-1 w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
            style={{ border: "1px solid var(--input-border)", background: "var(--input-bg)", color: "var(--input-text)" }}
          >
            <option value="">Pilih point</option>
            {POINT_VALUES.map((point) => (
              <option key={point} value={point}>
                {point === "M" ? "M - Master" : point === "W" ? "W - Watcher" : point}
              </option>
            ))}
          </select>

          {selectedPoint && (
            <div className="mt-2 inline-flex items-center gap-2 rounded-md px-2 py-1 text-xs font-semibold"
              style={{
                backgroundColor: pointColor(selectedPoint).bg,
                color: pointColor(selectedPoint).text,
              }}
            >
              Point terpilih: {selectedPoint}
            </div>
          )}
        </div>
      </section>
      </div>

      <section className="min-h-0 flex-1 rounded-lg border-theme surface">
        <div className="flex h-full min-h-0 flex-col px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-primary">Preview</h4>
            <span className="text-[11px] text-muted">{previewRows.length} perubahan</span>
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1">
            {previewRows.length > 0 ? (
              <div className="space-y-1">
                {previewRows.map((row) => (
                  <div
                    key={row.employee.id}
                    className="rounded-md px-2 py-2 text-xs"
                    style={{ border: "1px solid var(--border-subtle)", background: "var(--bg-subtle)" }}
                  >
                    <div className="font-semibold text-primary">{row.employee.name}</div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="truncate">{selectedSkill?.name ?? "-"}</span>
                      <span className="shrink-0 font-semibold text-secondary">
                        {row.oldDisplay} -&gt; {row.newDisplay}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md px-3 py-6 text-center text-xs text-muted surface-subtle">
                Lengkapi specialist, skill, staff, dan point untuk melihat preview.
              </div>
            )}
          </div>

          {error && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave || saving}
            className="mt-3 h-9 w-full rounded-md bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {saving ? "Saving..." : "Save Point"}
          </button>
        </div>
      </section>
    </div>
  );
}
