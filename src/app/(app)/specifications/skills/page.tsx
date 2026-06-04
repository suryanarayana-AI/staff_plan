"use client";

import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import type { Skill } from "@/types";

const CATEGORIES = ["3D Modeling", "2D / Layout", "IT / Tools", "Coordination", "Other"];

export default function SkillsPage() {
  const [skills, setSkills]         = useState<Skill[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState("");
  const [showForm, setShowForm]     = useState(false);
  const [editingId, setEditingId]   = useState<string | null>(null);
  const [name, setName]             = useState("");
  const [category, setCategory]     = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving]         = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/skills")
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setSkills)
      .catch(() => setError("Failed to load skills."))
      .finally(() => setLoading(false));
  }, []);

  const resetForm = () => { setName(""); setCategory(""); setDescription(""); setEditingId(null); setShowForm(false); };

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaving(true); setError("");
    try {
      if (editingId) {
        const res = await fetch(`/api/skills/${editingId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, category, description }) });
        if (!res.ok) throw new Error();
        const updated = await res.json();
        setSkills(skills.map((s) => (s.id === updated.id ? updated : s)));
      } else {
        const res = await fetch("/api/skills", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, category, description, order: skills.length }) });
        if (!res.ok) throw new Error();
        setSkills([...skills, await res.json()]);
      }
      resetForm();
    } catch { setError("Failed to save skill."); }
    finally { setSaving(false); }
  };

  const handleEdit = (skill: Skill) => { setEditingId(skill.id); setName(skill.name); setCategory(skill.category); setDescription(skill.description); setShowForm(true); };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setError("");
    try {
      const res = await fetch(`/api/skills/${deleteTarget}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setSkills(skills.filter((s) => s.id !== deleteTarget));
    } catch { setError("Failed to delete skill."); }
    setDeleteTarget(null);
  };

  const grouped = skills.reduce<Record<string, Skill[]>>((acc, s) => { const cat = s.category || "Uncategorized"; (acc[cat] ??= []).push(s); return acc; }, {});

  if (loading) {
    return (
      <div className="p-6">
        <h1 className="mb-6 text-2xl font-bold text-primary">Skills Catalog</h1>
        <div className="space-y-3">{[...Array(5)].map((_, i) => <div key={i} className="h-14 animate-pulse rounded-lg surface-subtle" />)}</div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-primary">Skills Catalog</h1>
          <p className="text-sm text-muted mt-1">Manage specialist skills used for project staffing</p>
        </div>
        <button onClick={() => { resetForm(); setShowForm(true); }}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Add Skill
        </button>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      {showForm && (
        <div className="mb-6 rounded-lg p-4 surface border-theme">
          <h3 className="mb-3 text-sm font-semibold text-secondary">{editingId ? "Edit Skill" : "New Skill"}</h3>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Skill name (e.g. Fenster)" disabled={saving} className="input-theme" />
              <select value={category} onChange={(e) => setCategory(e.target.value)} disabled={saving} className="input-theme">
                <option value="">Select category...</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" disabled={saving} className="input-theme" />
            </div>
            <div className="flex gap-2">
              <button onClick={handleSave} disabled={saving || !name.trim()}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">
                {editingId ? "Update" : "Add"}
              </button>
              <button onClick={resetForm} disabled={saving}
                className="rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50 transition-colors surface border-theme text-secondary"
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {Object.keys(grouped).length === 0 && (
        <div className="rounded-lg px-4 py-8 text-center text-sm text-muted surface border-theme">
          No skills yet. Click &quot;Add Skill&quot; to get started.
        </div>
      )}

      {Object.entries(grouped).map(([cat, catSkills]) => (
        <div key={cat} className="mb-6">
          <h3 className="mb-2 text-sm font-semibold text-muted uppercase tracking-wider">{cat}</h3>
          <div className="rounded-lg overflow-hidden surface border-theme">
            <table className="w-full">
              <thead>
                <tr className="thead-theme">
                  <th className="th-theme">Name</th>
                  <th className="th-theme">Description</th>
                  <th className="th-theme text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {catSkills.map((skill) => (
                  <tr key={skill.id} className="tr-theme">
                    <td className="px-4 py-2.5 text-sm font-medium text-primary">{skill.name}</td>
                    <td className="px-4 py-2.5 text-sm text-secondary">{skill.description || "-"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button onClick={() => handleEdit(skill)} className="mr-2 text-sm text-blue-600 hover:text-blue-700 transition-colors">Edit</button>
                      <button onClick={() => setDeleteTarget(skill.id)} className="text-sm text-red-600 hover:text-red-700 transition-colors">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {deleteTarget && (
        <ConfirmDialog title="Delete Skill"
          message="Are you sure? This will also remove this skill from all employee ratings and template roles."
          confirmLabel="Delete" confirmVariant="danger"
          onConfirm={handleDeleteConfirm} onCancel={() => setDeleteTarget(null)} />
      )}
    </div>
  );
}
