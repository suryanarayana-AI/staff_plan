"use client";

import { useEffect, useState, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { format } from "date-fns";
import type {
  Project, BudgetTierWithTemplates, BudgetTemplate,
  ProjectSpecWithRelations, RequirementSuggestion,
} from "@/types";

type Step = 1 | 2 | 3 | 4;
type AssignmentEntry = { requirementId: string; employeeId: string; };

export default function ConfigurePage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const projectId = searchParams.get("projectId");

  const [step, setStep] = useState<Step>(1);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tiers, setTiers] = useState<BudgetTierWithTemplates[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState(projectId || "");
  const [selectedTierId, setSelectedTierId] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [totalHours, setTotalHours] = useState("");
  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(new Date(Date.now() + 30 * 86400000), "yyyy-MM-dd"));
  const [spec, setSpec] = useState<ProjectSpecWithRelations | null>(null);
  const [suggestions, setSuggestions] = useState<RequirementSuggestion[]>([]);
  const [assigns, setAssigns] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      fetch("/api/projects").then((r) => r.json()),
      fetch("/api/budget-tiers").then((r) => r.json()),
    ])
      .then(([p, t]) => { setProjects(p); setTiers(t); })
      .catch(() => setError("Failed to load data."))
      .finally(() => setLoading(false));
  }, []);

  const selectedTier = tiers.find((t) => t.id === selectedTierId);
  const selectedTemplate = selectedTier?.templates.find((t) => t.id === selectedTemplateId);

  // Auto-select tier based on hours
  useEffect(() => {
    const hours = parseInt(totalHours, 10);
    if (!hours) return;
    const tier = tiers.find((t) => hours >= t.minHours && hours <= t.maxHours);
    if (tier) setSelectedTierId(tier.id);
  }, [totalHours, tiers]);

  // Step 2: Create spec
  const handleCreateSpec = useCallback(async () => {
    if (!selectedProjectId || !selectedTemplateId) return;
    setSaving(true); setError("");
    try {
      const res = await fetch("/api/project-specs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: selectedProjectId, templateId: selectedTemplateId,
          totalHours: parseInt(totalHours, 10) || 0,
          startDate, endDate,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed");
      }
      const created = await res.json();
      setSpec(created);

      // Update dates
      await fetch(`/api/project-specs/${created.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate, endDate }),
      });

      setStep(3);
    } catch (e) { setError((e as Error).message || "Failed to create spec."); }
    finally { setSaving(false); }
  }, [selectedProjectId, selectedTemplateId, totalHours, startDate, endDate]);

  // Step 3: Load suggestions
  useEffect(() => {
    if (step !== 3 || !spec) return;
    fetch(`/api/project-specs/${spec.id}/suggest`)
      .then((r) => r.json())
      .then(setSuggestions)
      .catch(() => setError("Failed to load suggestions."));
  }, [step, spec]);

  // Step 4: Generate assignments
  const handleGenerate = useCallback(async () => {
    if (!spec) return;
    setSaving(true); setError("");
    try {
      const assignments = Array.from(assigns.entries()).map(([reqId, empId]) => ({
        requirementId: reqId, employeeId: empId,
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
      }));
      const res = await fetch(`/api/project-specs/${spec.id}/generate-assignments`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignments }),
      });
      if (!res.ok) throw new Error();
      router.push("/planning");
    } catch { setError("Failed to generate assignments."); }
    finally { setSaving(false); }
  }, [spec, assigns, startDate, endDate, router]);

  const inputCls = "input-theme";

  if (loading) return (
    <div className="p-6">
      <h1 className="mb-6 text-2xl font-bold text-primary">Configure Project</h1>
      <div className="h-64 animate-pulse rounded-lg surface-subtle" />
    </div>
  );

  return (
    <div className="p-6 max-w-4xl">
      <h1 className="text-2xl font-bold text-primary mb-1">Configure Project Staffing</h1>
      <p className="text-sm text-muted mb-6">Select template and assign employees based on skill requirements</p>

      {error && <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      {/* Steps indicator */}
      <div className="mb-8 flex items-center gap-2">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${
              step >= s ? "bg-blue-600 text-white" : ""
            }`}
              style={step < s ? { background: "var(--bg-muted)", color: "var(--text-muted)" } : {}}
            >{s}</div>
            <span className="text-sm" style={{ color: step >= s ? "var(--text-primary)" : "var(--text-muted)" }}>
              {s === 1 ? "Select" : s === 2 ? "Review" : s === 3 ? "Assign" : "Generate"}
            </span>
            {s < 4 && <div className="h-px w-8" style={{ background: step > s ? "#3b82f6" : "var(--border)" }} />}
          </div>
        ))}
      </div>

      {/* Step 1 */}
      {step === 1 && (
        <div className="space-y-4 rounded-lg p-6 surface border-theme">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary">Project</label>
              <select value={selectedProjectId} onChange={(e) => setSelectedProjectId(e.target.value)} className={`w-full ${inputCls}`}>
                <option value="">Select project...</option>
                {projects.filter((p) => p.status === "ACTIVE").map((p) => (
                  <option key={p.id} value={p.id}>{p.code} - {p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary">Total Budget Hours</label>
              <input value={totalHours} onChange={(e) => setTotalHours(e.target.value)} type="number" placeholder="e.g. 280" className={`w-full ${inputCls}`} />
            </div>
          </div>

          {selectedTierId && (
            <div className="rounded-md p-3" style={{ background: "var(--nav-active-bg)", border: "1px solid #93c5fd" }}>
              <p className="text-sm" style={{ color: "var(--nav-active-text)" }}>
                Suggested tier: <strong>{selectedTier?.name}</strong> ({selectedTier?.minHours}-{selectedTier?.maxHours} jam, {selectedTier?.headcount} orang)
              </p>
            </div>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-secondary">Budget Tier</label>
            <select value={selectedTierId} onChange={(e) => { setSelectedTierId(e.target.value); setSelectedTemplateId(""); }} className={`w-full ${inputCls}`}>
              <option value="">Select tier...</option>
              {tiers.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.minHours}-{t.maxHours} jam, {t.headcount} orang)</option>)}
            </select>
          </div>

          {selectedTier && (
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary">Template Variant</label>
              <div className="grid grid-cols-2 gap-3">
                {selectedTier.templates.map((tmpl) => (
                  <button key={tmpl.id} onClick={() => setSelectedTemplateId(tmpl.id)}
                    className="rounded-lg p-3 text-left transition-colors"
                    style={selectedTemplateId === tmpl.id
                      ? { border: "1px solid #3b82f6", background: "var(--nav-active-bg)", boxShadow: "0 0 0 1px #3b82f6" }
                      : { border: "1px solid var(--border)", background: "var(--bg-elevated)" }
                    }
                    onMouseEnter={e => { if (selectedTemplateId !== tmpl.id) (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--text-muted)"; }}
                    onMouseLeave={e => { if (selectedTemplateId !== tmpl.id) (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; }}
                  >
                    <div className="text-sm font-medium text-primary">{tmpl.name}</div>
                    <div className="mt-1 text-xs text-muted">{tmpl.roles?.length || 0} roles defined</div>
                    {tmpl.roles?.map((r) => (
                      <div key={r.id} className="text-[10px] text-muted mt-0.5">
                        {r.roleName}{r.requiredSkill ? ` (${r.requiredSkill.name})` : ""}
                      </div>
                    ))}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={`w-full ${inputCls}`} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={`w-full ${inputCls}`} />
            </div>
          </div>

          <button onClick={() => setStep(2)} disabled={!selectedProjectId || !selectedTemplateId}
            className="rounded-md bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">
            Next: Review Requirements
          </button>
        </div>
      )}

      {/* Step 2 */}
      {step === 2 && selectedTemplate && (
        <div className="space-y-4 rounded-lg p-6 surface border-theme">
          <h3 className="text-base font-semibold text-primary">{selectedTier?.name} / {selectedTemplate.name}</h3>
          <p className="text-sm text-muted">Roles that will be created for this project:</p>
          <div className="space-y-2">
            {selectedTemplate.roles?.map((role, i) => (
              <div key={role.id} className="flex items-center justify-between rounded-md px-4 py-2" style={{ border: "1px solid var(--border-subtle)" }}>
                <div className="flex items-center gap-3">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium"
                    style={{ background: "var(--bg-muted)", color: "var(--text-secondary)" }}>{i + 1}</span>
                  <span className="text-sm font-medium text-primary">{role.roleName}</span>
                </div>
                {role.requiredSkill && (
                  <span className="rounded bg-blue-100 dark:bg-blue-950/80 px-2 py-0.5 text-xs text-blue-600 dark:text-blue-400">
                    {role.requiredSkill.name} &ge; {role.minRating}
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-3 pt-2">
            <button onClick={() => setStep(1)}
              className="rounded-md px-4 py-2 text-sm transition-colors surface border-theme text-secondary"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
            >Back</button>
            <button onClick={handleCreateSpec} disabled={saving}
              className="rounded-md bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">
              {saving ? "Creating..." : "Confirm & Find Employees"}
            </button>
          </div>
        </div>
      )}

      {/* Step 3 */}
      {step === 3 && spec && (
        <div className="space-y-4 rounded-lg p-6 surface border-theme">
          <h3 className="text-base font-semibold text-primary">Assign Employees</h3>
          <p className="text-sm text-muted">Select an employee for each role. Suggestions are ranked by skill rating and availability.</p>
          <div className="space-y-4">
            {suggestions.map((sug) => (
              <div key={sug.requirementId} className="rounded-lg p-4" style={{ border: "1px solid var(--border-subtle)" }}>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold text-primary">{sug.roleName}</span>
                  <span className="text-xs text-muted">Skill: {sug.skillName}</span>
                </div>
                {sug.candidates.length === 0 ? (
                  <p className="text-xs text-amber-600">No employees match the minimum skill requirement.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {sug.candidates.slice(0, 6).map((c) => {
                      const selected = assigns.get(sug.requirementId) === c.employeeId;
                      return (
                        <button key={c.employeeId}
                          onClick={() => setAssigns((prev) => { const n = new Map(prev); n.set(sug.requirementId, c.employeeId); return n; })}
                          className="flex items-center justify-between rounded-md px-3 py-2 text-left text-sm transition-colors"
                          style={selected
                            ? { border: "1px solid #3b82f6", background: "var(--nav-active-bg)", boxShadow: "0 0 0 1px #3b82f6" }
                            : { border: "1px solid var(--border)", background: "var(--bg-elevated)" }
                          }
                          onMouseEnter={e => { if (!selected) (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--text-muted)"; }}
                          onMouseLeave={e => { if (!selected) (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; }}
                        >
                          <div>
                            <div className="font-medium text-primary">{c.employeeName}</div>
                            <div className="text-[10px] text-muted">{c.currentLoad} active assignments</div>
                          </div>
                          <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${
                            c.ratingLabel === "M" ? "bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300" : c.ratingLabel === "W" ? "bg-purple-100 text-purple-700 dark:bg-purple-950/80 dark:text-purple-300" : "bg-green-100 dark:bg-green-950/80 text-green-700 dark:text-green-300"
                          }`}>
                            {c.ratingLabel || c.rating}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-3 pt-2">
            <button onClick={() => setStep(2)}
              className="rounded-md px-4 py-2 text-sm transition-colors surface border-theme text-secondary"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
            >Back</button>
            <button onClick={() => setStep(4)} disabled={assigns.size === 0}
              className="rounded-md bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors">
              Next: Preview &amp; Generate
            </button>
          </div>
        </div>
      )}

      {/* Step 4 */}
      {step === 4 && spec && (
        <div className="space-y-4 rounded-lg p-6 surface border-theme">
          <h3 className="text-base font-semibold text-primary">Preview Assignments</h3>
          <p className="text-sm text-muted">
            {assigns.size} assignments will be created for project{" "}
            <strong className="text-primary">{spec.project.code}</strong> from {startDate} to {endDate}
          </p>
          <div className="space-y-2">
            {suggestions.filter((s) => assigns.has(s.requirementId)).map((sug) => {
              const empId = assigns.get(sug.requirementId)!;
              const candidate = sug.candidates.find((c) => c.employeeId === empId);
              return (
                <div key={sug.requirementId} className="flex items-center justify-between rounded-md px-4 py-2" style={{ border: "1px solid var(--border-subtle)" }}>
                  <span className="text-sm text-primary">{sug.roleName} ({sug.skillName})</span>
                  <span className="text-sm font-medium text-blue-600">{candidate?.employeeName}</span>
                </div>
              );
            })}
          </div>
          <div className="flex gap-3 pt-2">
            <button onClick={() => setStep(3)}
              className="rounded-md px-4 py-2 text-sm transition-colors surface border-theme text-secondary"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
            >Back</button>
            <button onClick={handleGenerate} disabled={saving}
              className="rounded-md bg-green-600 px-6 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors">
              {saving ? "Generating..." : "Generate Assignments"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
