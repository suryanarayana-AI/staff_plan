"use client";

import { useEffect, useState, useCallback } from "react";
import GanttChart from "@/components/gantt/GanttChart";
import type { Employee, Project, AssignmentWithRelations, LeaveWithEmployee } from "@/types";

export default function PlanningPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [assignments, setAssignments] = useState<AssignmentWithRelations[]>([]);
  const [leaves, setLeaves] = useState<LeaveWithEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchData = useCallback(async () => {
    try {
      const [empRes, projRes, assignRes, leaveRes] = await Promise.all([
        fetch("/api/employees"),
        fetch("/api/projects?source=planning"),
        fetch("/api/assignments"),
        fetch("/api/leaves"),
      ]);
      if (!empRes.ok || !projRes.ok || !assignRes.ok || !leaveRes.ok) throw new Error();
      const [emps, projs, assigns, lvs] = await Promise.all([
        empRes.json(), projRes.json(), assignRes.json(), leaveRes.json(),
      ]);
      setEmployees(
        emps
          .filter((employee: Employee) => employee.status === "ACTIVE")
          .sort((a: Employee, b: Employee) => a.order - b.order),
      );
      setProjects(projs);
      setAssignments(assigns);
      setLeaves(lvs);
    } catch {
      setError("Failed to load planning data. Please refresh the page.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  if (loading) {
    return (
      <div className="flex h-full flex-col">
        <div
          className="flex items-center gap-3 px-4 py-3"
          style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-sidebar)" }}
        >
          <div className="h-5 w-28 animate-pulse rounded" style={{ background: "var(--bg-muted)" }} />
          <div className="h-8 w-36 animate-pulse rounded" style={{ background: "var(--bg-subtle)" }} />
          <div className="flex gap-1">
            {[8, 16, 8].map((w, i) => (
              <div key={i} className={`h-8 w-${w} animate-pulse rounded`} style={{ background: "var(--bg-subtle)" }} />
            ))}
          </div>
          <div className="flex-1" />
          <div className="h-8 w-32 animate-pulse rounded" style={{ background: "var(--bg-subtle)" }} />
        </div>
        <div className="flex flex-1 overflow-hidden">
          <div className="w-[180px] p-3 space-y-4" style={{ borderRight: "1px solid var(--border)", background: "var(--bg-sidebar)" }}>
            {[...Array(8)].map((_, i) => (
              <div key={i} className="space-y-1">
                <div className="h-4 w-24 animate-pulse rounded" style={{ background: "var(--bg-muted)" }} />
                <div className="h-3 w-16 animate-pulse rounded" style={{ background: "var(--bg-subtle)" }} />
              </div>
            ))}
          </div>
          <div className="flex-1 p-4 space-y-3">
            {[45, 62, 38, 55, 70, 42, 58, 35].map((w, i) => (
              <div key={i} className="flex items-center gap-4">
                <div className="h-7 animate-pulse rounded" style={{ width: `${w}%`, background: "var(--bg-subtle)" }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
            <svg className="h-6 w-6 text-red-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
          </div>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>{error}</p>
          <button
            onClick={() => { setError(""); setLoading(true); fetchData(); }}
            className="mt-3 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <GanttChart
        employees={employees}
        projects={projects}
        assignments={assignments}
        leaves={leaves}
        onAssignmentsChange={setAssignments}
        onLeavesChange={setLeaves}
      />
    </div>
  );
}
