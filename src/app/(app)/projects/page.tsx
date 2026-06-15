"use client";

import { useEffect, useState, useMemo } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import DataTable, { type DTColumn } from "@/components/DataTable";
import type { Project } from "@/types";

// Kept as first-pick pool; once exhausted the generator takes over.
const SEED_COLORS = [
  "#3B82F6", "#10B981", "#8B5CF6", "#F59E0B",
  "#EF4444", "#EC4899", "#06B6D4", "#84CC16",
];

/** Normalize hex to lowercase 7-char format for comparison */
function normalizeHex(hex: string): string {
  let h = hex.trim().toLowerCase();
  if (h.length === 4) h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  return h;
}

/** Convert hex to HSL [0-360, 0-100, 0-100] */
function hexToHsl(hex: string): [number, number, number] {
  const h = normalizeHex(hex);
  const r = parseInt(h.slice(1, 3), 16) / 255;
  const g = parseInt(h.slice(3, 5), 16) / 255;
  const b = parseInt(h.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue = 0;
  if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) hue = ((b - r) / d + 2) / 6;
  else hue = ((r - g) / d + 4) / 6;
  return [hue * 360, s * 100, l * 100];
}

/**
 * Perceptual color distance in HSL space.
 * Returns 0 (identical) to ~1+ (very different).
 * Threshold < 0.18 = visually too similar to distinguish in a Gantt chart.
 */
function colorDistance(a: string, b: string): number {
  const [h1, s1, l1] = hexToHsl(a);
  const [h2, s2, l2] = hexToHsl(b);
  // Circular hue distance (0-180 mapped to 0-1)
  const dh = Math.min(Math.abs(h1 - h2), 360 - Math.abs(h1 - h2)) / 180;
  const ds = Math.abs(s1 - s2) / 100;
  const dl = Math.abs(l1 - l2) / 100;
  // Weight hue more heavily since it's the primary visual differentiator
  return Math.sqrt(dh * dh * 2 + ds * ds + dl * dl);
}

const SIMILAR_THRESHOLD = 0.18;

type ColorMatch = { project: Project; exact: boolean };

/** Find exact or similar color match among other projects */
function findColorMatch(
  hex: string,
  projects: Project[],
  editingId: string | null,
): ColorMatch | null {
  const norm = normalizeHex(hex);
  const others = projects.filter((p) => p.id !== editingId);
  // Exact match first
  const exact = others.find((p) => normalizeHex(p.color) === norm);
  if (exact) return { project: exact, exact: true };
  // Similar match
  let closest: { project: Project; dist: number } | null = null;
  for (const p of others) {
    const dist = colorDistance(hex, p.color);
    if (dist < SIMILAR_THRESHOLD && (!closest || dist < closest.dist)) {
      closest = { project: p, dist };
    }
  }
  return closest ? { project: closest.project, exact: false } : null;
}

/** Convert HSL to hex */
function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Generate a color maximally distant from all existing project colors.
 * Scans the hue wheel in steps, picks the hue with the largest minimum distance.
 */
function generateUniqueColor(projects: Project[], editingId: string | null): string {
  const others = projects.filter((p) => p.id !== editingId);
  if (others.length === 0) return SEED_COLORS[0];

  const existingHues = others.map((p) => hexToHsl(p.color)[0]);

  let bestHue = 0;
  let bestMinDist = -1;

  // Test 72 hues (every 5 degrees)
  for (let h = 0; h < 360; h += 5) {
    const candidate = hslToHex(h, 70, 50);
    let minDist = Infinity;
    for (const p of others) {
      const d = colorDistance(candidate, p.color);
      if (d < minDist) minDist = d;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestHue = h;
    }
  }

  return hslToHex(bestHue, 70, 50);
}

/** Find the first preset color not used/similar, or generate a new unique one */
function findNextAvailableColor(projects: Project[], editingId: string | null): string {
  const preset = SEED_COLORS.find((c) => !findColorMatch(c, projects, editingId));
  if (preset) return preset;
  return generateUniqueColor(projects, editingId);
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [color, setColor] = useState("#3B82F6");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [projectSort, setProjectSort] = useState<import("@/components/DataTable").SortState>(null);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setProjects)
      .catch(() => setError("Failed to load projects."))
      .finally(() => setLoading(false));
  }, []);

  // Check if the currently selected color clashes with an existing project
  const colorMatch = useMemo<ColorMatch | null>(() => {
    if (!color) return null;
    return findColorMatch(color, projects, editingId);
  }, [color, projects, editingId]);

  const resetForm = () => {
    setCode(""); setName(""); setLocation("");
    setColor(findNextAvailableColor(projects, null));
    setEditingId(null); setShowForm(false);
  };

  const handleSave = async () => {
    if (!code.trim() || !name.trim() || saving) return;
    setSaving(true);
    setError("");

    try {
      if (editingId) {
        const res = await fetch(`/api/projects/${editingId}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, name, location, color }),
        });
        if (!res.ok) throw new Error();
        const updated = await res.json();
        setProjects(projects.map((p) => (p.id === updated.id ? updated : p)));
      } else {
        const res = await fetch("/api/projects", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, name, location, color }),
        });
        if (!res.ok) throw new Error();
        const created = await res.json();
        setProjects([created, ...projects]);
      }
      resetForm();
    } catch {
      setError("Failed to save project. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (proj: Project) => {
    setEditingId(proj.id); setCode(proj.code); setName(proj.name);
    setLocation(proj.location); setColor(proj.color);
    setShowForm(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setError("");
    try {
      const res = await fetch(`/api/projects/${deleteTarget}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setProjects(projects.filter((p) => p.id !== deleteTarget));
    } catch {
      setError("Failed to delete project.");
    }
    setDeleteTarget(null);
  };

  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    color: "var(--input-text)",
    borderRadius: "0.375rem",
    padding: "0.5rem 0.75rem",
    fontSize: "0.875rem",
  };
  const inputFocusCls = "focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 disabled:opacity-50 transition-colors";

  if (loading) {
    return (
      <div className="p-6">
        <h1 className="mb-6 text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Projects</h1>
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
        <h1 className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>Projects</h1>
        <button onClick={() => { resetForm(); setColor(findNextAvailableColor(projects, null)); setShowForm(true); }}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Add Project
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>
      )}

      {showForm && (
        <div className="mb-6 rounded-lg p-4" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
          <h3 className="mb-3 text-sm font-semibold" style={{ color: "var(--text-secondary)" }}>
            {editingId ? "Edit Project" : "New Project"}
          </h3>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (e.g. 61_1234_5)" disabled={saving} className={inputFocusCls} style={inputStyle} />
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Project Name" disabled={saving} className={inputFocusCls} style={inputStyle} />
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location" disabled={saving} className={inputFocusCls} style={inputStyle} />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-sm" style={{ color: "var(--text-secondary)" }}>Color:</span>
              <div className="flex items-center gap-2.5 rounded-md px-3 py-1.5" style={{ background: "var(--bg-subtle)", border: "1px solid var(--border)" }}>
                <div className="h-6 w-6 rounded-full ring-1 ring-black/10" style={{ backgroundColor: color }} />
                <span className="text-sm font-mono" style={{ color: "var(--text-primary)" }}>{color}</span>
                {!colorMatch && (
                  <span className="flex items-center gap-1 text-[11px] text-green-600">
                    <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
                    Unique
                  </span>
                )}
                {colorMatch && (
                  <span className={`flex items-center gap-1 text-[11px] ${colorMatch.exact ? "text-amber-600" : "text-amber-500"}`}>
                    <svg className="h-3 w-3 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                    </svg>
                    {colorMatch.exact ? `Same as ${colorMatch.project.code}` : `Similar to ${colorMatch.project.code}`}
                  </span>
                )}
              </div>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)}
                className="h-7 w-7 cursor-pointer rounded" style={{ border: "1px solid var(--border)" }} title="Pick custom color" />
              <button type="button" onClick={() => setColor(generateUniqueColor(projects, editingId))}
                className="text-xs text-blue-600 hover:text-blue-700 font-medium transition-colors" title="Generate a new unique color">
                Regenerate
              </button>
              <div className="flex items-center gap-2 ml-auto">
                <button onClick={handleSave} disabled={saving || !code.trim() || !name.trim()}
                  className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2 transition-colors">
                  {saving && (
                    <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                      <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                    </svg>
                  )}
                  {editingId ? "Update" : "Add"}
                </button>
                <button onClick={resetForm} disabled={saving}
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
        </div>
      )}

      <div className="rounded-lg overflow-x-auto" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
        <DataTable<Project>
          data={projects}
          rowKey={(p) => p.id}
          sort={projectSort}
          onSortChange={setProjectSort}
          emptyState={
            <div className="px-4 py-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              No projects yet. Click &quot;Add Project&quot; to get started.
            </div>
          }
          columns={[
            { id: "color", header: "Color", width: 64,
              cell: (p) => <div className="h-5 w-5 rounded-full" style={{ backgroundColor: p.color }} /> },
            { id: "code", header: "Code", sortable: true, sortValue: (p) => p.code,
              cell: (p) => <span className="text-sm font-mono font-medium" style={{ color: "var(--text-primary)" }}>{p.code}</span> },
            { id: "name", header: "Name", sortable: true, sortValue: (p) => p.name,
              cell: (p) => <span className="text-sm" style={{ color: "var(--text-primary)" }}>{p.name}</span> },
            { id: "location", header: "Location", sortable: true, sortValue: (p) => p.location,
              cell: (p) => <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{p.location || "-"}</span> },
            { id: "status", header: "Status", sortable: true, sortValue: (p) => p.status,
              cell: (p) => (
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                  p.status === "ACTIVE"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300"
                }`}>{p.status}</span>
              ) },
            { id: "actions", header: "Actions", align: "right", width: 140,
              cell: (p) => (
                <span onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => handleEdit(p)} className="mr-2 text-sm text-blue-600 dark:text-blue-400 hover:brightness-110 transition-colors">Edit</button>
                  <button onClick={() => setDeleteTarget(p.id)} className="text-sm text-red-600 dark:text-red-400 hover:brightness-110 transition-colors">Delete</button>
                </span>
              ) },
          ] satisfies DTColumn<Project>[]}
        />
      </div>

      {deleteTarget && (
        <ConfirmDialog title="Delete Project"
          message="Are you sure you want to delete this project? All associated assignments will also be removed."
          confirmLabel="Delete" confirmVariant="danger"
          onConfirm={handleDeleteConfirm} onCancel={() => setDeleteTarget(null)} />
      )}
    </div>
  );
}
