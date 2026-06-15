"use client";

import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import type { BudgetTierWithTemplates, Skill, TemplateRole } from "@/types";

export default function TiersPage() {
  const [tiers, setTiers] = useState<BudgetTierWithTemplates[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Tier form
  const [showTierForm, setShowTierForm] = useState(false);
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [tierName, setTierName] = useState("");
  const [tierMin, setTierMin] = useState("");
  const [tierMax, setTierMax] = useState("");
  const [tierHead, setTierHead] = useState("");

  // Template form
  const [templateTierId, setTemplateTierId] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState("");

  // Role form
  const [roleTemplateId, setRoleTemplateId] = useState<string | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleSkillId, setRoleSkillId] = useState("");
  const [roleMinRating, setRoleMinRating] = useState("2");

  // Expand state
  const [expandedTiers, setExpandedTiers] = useState<Set<string>>(new Set());
  const [expandedTemplates, setExpandedTemplates] = useState<Set<string>>(new Set());

  const [deleteTarget, setDeleteTarget] = useState<{ type: string; id: string; label: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchData = () => {
    Promise.all([
      fetch("/api/budget-tiers").then((r) => r.json()),
      fetch("/api/skills").then((r) => r.json()),
    ])
      .then(([t, s]) => { setTiers(t); setSkills(s); })
      .catch(() => setError("Failed to load data."))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(); }, []);

  const toggle = (set: Set<string>, id: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  };

  // --- Tier CRUD ---
  const saveTier = async () => {
    if (!tierName.trim() || saving) return;
    setSaving(true); setError("");
    try {
      const body = { name: tierName, minHours: +tierMin, maxHours: +tierMax, headcount: +tierHead, order: tiers.length };
      if (editingTierId) {
        const res = await fetch(`/api/budget-tiers/${editingTierId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error();
        const updated = await res.json();
        setTiers(tiers.map((t) => (t.id === updated.id ? updated : t)));
      } else {
        const res = await fetch("/api/budget-tiers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error();
        const created = await res.json();
        setTiers([...tiers, created]);
      }
      setShowTierForm(false); setEditingTierId(null); setTierName(""); setTierMin(""); setTierMax(""); setTierHead("");
    } catch { setError("Failed to save tier."); }
    finally { setSaving(false); }
  };

  // --- Template CRUD ---
  const saveTemplate = async () => {
    if (!templateName.trim() || !templateTierId || saving) return;
    setSaving(true); setError("");
    try {
      const res = await fetch("/api/budget-templates", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ budgetTierId: templateTierId, name: templateName, order: 0 }),
      });
      if (!res.ok) throw new Error();
      fetchData(); setTemplateTierId(null); setTemplateName("");
    } catch { setError("Failed to save template."); }
    finally { setSaving(false); }
  };

  // --- Role CRUD ---
  const saveRole = async () => {
    if (!roleName.trim() || !roleTemplateId || saving) return;
    setSaving(true); setError("");
    try {
      const res = await fetch("/api/template-roles", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: roleTemplateId, roleName, requiredSkillId: roleSkillId || null, minRating: +roleMinRating }),
      });
      if (!res.ok) throw new Error();
      fetchData(); setRoleTemplateId(null); setRoleName(""); setRoleSkillId(""); setRoleMinRating("2");
    } catch { setError("Failed to save role."); }
    finally { setSaving(false); }
  };

  // --- Delete ---
  const handleDelete = async () => {
    if (!deleteTarget) return;
    setError("");
    try {
      const urlMap: Record<string, string> = {
        tier: `/api/budget-tiers/${deleteTarget.id}`,
        template: `/api/budget-templates/${deleteTarget.id}`,
        role: `/api/template-roles/${deleteTarget.id}`,
      };
      const res = await fetch(urlMap[deleteTarget.type], { method: "DELETE" });
      if (!res.ok) throw new Error();
      fetchData();
    } catch { setError("Failed to delete."); }
    setDeleteTarget(null);
  };

  const inputCls = "input-theme text-sm py-1.5";

  if (loading) return (
    <div className="p-6">
      <h1 className="mb-6 text-2xl font-bold text-primary">Budget Tiers &amp; Templates</h1>
      <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-20 animate-pulse rounded-lg surface-subtle" />)}</div>
    </div>
  );

  return (
    <div className="p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-primary">Budget Tiers &amp; Templates</h1>
          <p className="text-sm text-muted mt-1">Define staffing templates for different project budget ranges</p>
        </div>
        <button onClick={() => { setShowTierForm(true); setEditingTierId(null); setTierName(""); setTierMin(""); setTierMax(""); setTierHead(""); }}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
          Add Tier
        </button>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      {showTierForm && (
        <div className="mb-6 rounded-lg p-4 surface border-theme">
          <h3 className="mb-3 text-sm font-semibold text-secondary">{editingTierId ? "Edit Tier" : "New Budget Tier"}</h3>
          <div className="flex flex-wrap gap-3">
            <input value={tierName} onChange={(e) => setTierName(e.target.value)} placeholder="Tier name (e.g. Tier 1)" className={inputCls} />
            <input value={tierMin} onChange={(e) => setTierMin(e.target.value)} placeholder="Min hours" type="number" className={`${inputCls} w-28`} />
            <input value={tierMax} onChange={(e) => setTierMax(e.target.value)} placeholder="Max hours" type="number" className={`${inputCls} w-28`} />
            <input value={tierHead} onChange={(e) => setTierHead(e.target.value)} placeholder="Headcount" type="number" className={`${inputCls} w-28`} />
            <button onClick={saveTier} disabled={saving || !tierName.trim()} className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">
              {editingTierId ? "Update" : "Add"}
            </button>
            <button onClick={() => setShowTierForm(false)}
              className="rounded-md px-4 py-1.5 text-sm surface border-theme text-secondary transition-colors"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
            >Cancel</button>
          </div>
        </div>
      )}

      {tiers.length === 0 && !showTierForm && (
        <div className="rounded-lg px-4 py-8 text-center text-sm text-muted surface border-theme">No budget tiers yet.</div>
      )}

      <div className="space-y-4">
        {tiers.map((tier) => (
          <div key={tier.id} className="rounded-lg overflow-hidden surface border-theme">
            {/* Tier header */}
            <div
              className="flex items-center justify-between px-4 py-3 cursor-pointer"
              style={{ background: "var(--bg-subtle)" }}
              onClick={() => toggle(expandedTiers, tier.id, setExpandedTiers)}
            >
              <div className="flex items-center gap-3">
                <svg className={`h-4 w-4 text-muted transition-transform ${expandedTiers.has(tier.id) ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
                <div>
                  <span className="font-semibold text-primary">{tier.name}</span>
                  <span className="ml-3 text-sm text-muted">{tier.minHours} - {tier.maxHours} jam</span>
                  <span className="ml-2 text-sm text-muted">{tier.headcount} orang</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">{tier.templates.length} templates</span>
                <button onClick={(e) => { e.stopPropagation(); setShowTierForm(true); setEditingTierId(tier.id); setTierName(tier.name); setTierMin(String(tier.minHours)); setTierMax(String(tier.maxHours)); setTierHead(String(tier.headcount)); }}
                  className="text-xs text-blue-600 hover:text-blue-700 transition-colors">Edit</button>
                <button onClick={(e) => { e.stopPropagation(); setDeleteTarget({ type: "tier", id: tier.id, label: tier.name }); }}
                  className="text-xs text-red-600 hover:text-red-700 transition-colors">Delete</button>
              </div>
            </div>

            {/* Templates */}
            {expandedTiers.has(tier.id) && (
              <div style={{ borderTop: "1px solid var(--border-subtle)" }}>
                {tier.templates.map((tmpl) => (
                  <div key={tmpl.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                    <div
                      className="flex items-center justify-between px-6 py-2 cursor-pointer transition-colors"
                      onClick={() => toggle(expandedTemplates, tmpl.id, setExpandedTemplates)}
                      onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--nav-hover-bg)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = ""; }}
                    >
                      <div className="flex items-center gap-2">
                        <svg className={`h-3 w-3 text-muted transition-transform ${expandedTemplates.has(tmpl.id) ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                        </svg>
                        <span className="text-sm font-medium text-primary">{tmpl.name}</span>
                        <span className="text-xs text-muted">{tmpl.roles.length} roles</span>
                      </div>
                      <button onClick={(e) => { e.stopPropagation(); setDeleteTarget({ type: "template", id: tmpl.id, label: tmpl.name }); }}
                        className="text-xs text-red-500 hover:text-red-600 transition-colors">Remove</button>
                    </div>

                    {/* Roles */}
                    {expandedTemplates.has(tmpl.id) && (
                      <div className="px-8 py-2" style={{ background: "var(--bg-subtle)" }}>
                        {tmpl.roles.map((role: TemplateRole) => (
                          <div key={role.id} className="flex items-center justify-between py-1 text-sm">
                            <div className="flex items-center gap-3">
                              <span className="text-secondary">{role.roleName}</span>
                              {role.requiredSkill && (
                                <span className="rounded bg-blue-100 dark:bg-blue-950/80 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                                  {role.requiredSkill.name} &ge; {role.minRating}
                                </span>
                              )}
                            </div>
                            <button onClick={() => setDeleteTarget({ type: "role", id: role.id, label: role.roleName })}
                              className="text-[10px] text-red-400 hover:text-red-500 transition-colors">Remove</button>
                          </div>
                        ))}

                        {roleTemplateId === tmpl.id ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2 pt-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                            <input value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="Role name" className="input-theme text-xs py-1" />
                            <select value={roleSkillId} onChange={(e) => setRoleSkillId(e.target.value)} className="input-theme text-xs py-1">
                              <option value="">Skill (optional)</option>
                              {skills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                            <input value={roleMinRating} onChange={(e) => setRoleMinRating(e.target.value)} type="number" min={1} max={5} className="input-theme text-xs py-1 w-16" placeholder="Min" />
                            <button onClick={saveRole} disabled={saving} className="rounded bg-blue-600 px-2 py-1 text-xs text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">Add</button>
                            <button onClick={() => setRoleTemplateId(null)} className="text-xs text-muted hover:text-secondary transition-colors">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => { setRoleTemplateId(tmpl.id); setRoleName(""); setRoleSkillId(""); setRoleMinRating("2"); }}
                            className="mt-1 text-xs text-blue-500 hover:text-blue-600 transition-colors">+ Add role</button>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {templateTierId === tier.id ? (
                  <div className="flex items-center gap-2 px-6 py-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                    <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Template name (e.g. Standar A)" className="input-theme text-xs" />
                    <button onClick={saveTemplate} disabled={saving} className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">Add</button>
                    <button onClick={() => setTemplateTierId(null)} className="text-xs text-muted hover:text-secondary transition-colors">Cancel</button>
                  </div>
                ) : (
                  <div className="px-6 py-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                    <button onClick={() => { setTemplateTierId(tier.id); setTemplateName(""); }}
                      className="text-xs text-blue-500 hover:text-blue-600 transition-colors">+ Add template variant</button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {deleteTarget && (
        <ConfirmDialog title={`Delete ${deleteTarget.type}`}
          message={`Delete "${deleteTarget.label}"? This action cannot be undone.`}
          confirmLabel="Delete" confirmVariant="danger"
          onConfirm={handleDelete} onCancel={() => setDeleteTarget(null)} />
      )}
    </div>
  );
}
