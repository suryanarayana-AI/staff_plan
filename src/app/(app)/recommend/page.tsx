"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import type { Employee, Skill, Auftrag } from "@/types";

// ─── Auftrag specialist → skill name mapping ─────────────
const AUFTRAG_SKILL_MAP: Record<string, { skillName: string; minRating: number }> = {
  specialistAtap:    { skillName: "Dach", minRating: 3 },
  specialistFenster: { skillName: "Fenster", minRating: 3 },
  specialistUmgebung:{ skillName: "3D Terrain / Umgebung", minRating: 3 },
  specialistTangga:  { skillName: "Treppe", minRating: 3 },
  specialistStahl:   { skillName: "Stahlkonstruktion", minRating: 3 },
  specialistPipa:    { skillName: "Leitungen", minRating: 3 },
};

// Difficulty map from Auftrag
const DIFFICULTY_MAP: Record<string, "leicht" | "mittel" | "hoch"> = {
  leicht: "leicht", gering: "leicht", einfach: "leicht",
  mittel: "mittel", standard: "mittel", normal: "mittel",
  hoch: "hoch", schwer: "hoch", komplex: "hoch",
};

type SkillReq = { skillName: string; skillId?: string; minRating: number; roleName?: string };
type WeightConfig = { skill: number; availability: number; workload: number; difficulty: number };

type Candidate = {
  employeeId: string;
  employeeName: string;
  position: string;
  rating: number;
  ratingLabel: string;
  totalScore: number;
  breakdown: { skill: number; availability: number; workload: number; difficulty: number };
  activeProjects: number;
  freeDays: number;
  projectDays: number;
};

type RecommendResult = {
  skillName: string;
  skillId?: string;
  roleName: string;
  minRating: number;
  candidates: Candidate[];
  warning?: string;
};

type ApiResponse = {
  results: RecommendResult[];
  weights: WeightConfig;
  period: { startDate: string; endDate: string; days: number };
};

// ─── Score bar colors ────────────────────────────────────
function scoreColor(score: number) {
  if (score >= 80) return "#3B82F6";
  if (score >= 60) return "#60A5FA";
  if (score >= 40) return "#93C5FD";
  return "#D1D5DB";
}

export default function RecommendPage() {
  // ─── Data ──────────────────────────────────────────────
  const [skills, setSkills] = useState<Skill[]>([]);
  const [auftraege, setAuftraege] = useState<Auftrag[]>([]);
  const [loading, setLoading] = useState(true);

  // ─── Input state ───────────────────────────────────────
  const [requirements, setRequirements] = useState<SkillReq[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [difficulty, setDifficulty] = useState<"leicht" | "mittel" | "hoch">("mittel");
  const [weights, setWeights] = useState<WeightConfig>({ skill: 40, availability: 25, workload: 20, difficulty: 15 });
  const [showWeights, setShowWeights] = useState(false);
  const [selectedAuftrag, setSelectedAuftrag] = useState("");

  // ─── Results state ─────────────────────────────────────
  const [results, setResults] = useState<ApiResponse | null>(null);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState("");
  const [selectedCandidates, setSelectedCandidates] = useState<Record<string, string>>({});
  const [assigning, setAssigning] = useState(false);
  const [assignSuccess, setAssignSuccess] = useState("");

  // ─── Fetch initial data ────────────────────────────────
  useEffect(() => {
    Promise.all([
      fetch("/api/skills").then((r) => r.json()),
      fetch("/api/auftraege").then((r) => r.json()),
    ]).then(([sks, aufs]) => {
      setSkills(sks);
      setAuftraege(aufs);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  // ─── Auto-extract from Auftrag ─────────────────────────
  const handleAuftragSelect = useCallback((auftragId: string) => {
    setSelectedAuftrag(auftragId);
    if (!auftragId) return;

    const auf = auftraege.find((a) => a.id === auftragId);
    if (!auf) return;

    const reqs: SkillReq[] = [];

    // Extract from specialist fields
    for (const [field, mapping] of Object.entries(AUFTRAG_SKILL_MAP)) {
      const value = (auf as Record<string, unknown>)[field] as string;
      if (value && value.trim()) {
        reqs.push({ skillName: mapping.skillName, minRating: mapping.minRating, roleName: `Specialist ${mapping.skillName}` });
      }
    }

    // Always add Preparing for any project
    reqs.push({ skillName: "Preparing", minRating: 2, roleName: "Preparing / Story Setting" });

    // Add Kontrolle for final check
    reqs.push({ skillName: "Kontrolle", minRating: 3, roleName: "Quality Control" });

    // Set difficulty from Auftrag
    const schwierigkeit = auf.schwierigkeitsgrad?.toLowerCase() || "mittel";
    setDifficulty(DIFFICULTY_MAP[schwierigkeit] || "mittel");

    // Set dates from Auftrag if available
    if (auf.aufnahmeVon) setStartDate(auf.aufnahmeVon.slice(0, 10));
    if (auf.datenabgabe) setEndDate(auf.datenabgabe.slice(0, 10));
    else if (auf.aufnahmeBis) setEndDate(auf.aufnahmeBis.slice(0, 10));

    setRequirements(reqs);
  }, [auftraege]);

  // ─── Add/remove requirements ───────────────────────────
  const addRequirement = useCallback(() => {
    setRequirements((prev) => [...prev, { skillName: "", minRating: 2, roleName: "" }]);
  }, []);

  const updateRequirement = useCallback((idx: number, field: string, value: string | number) => {
    setRequirements((prev) => prev.map((r, i) => i === idx ? { ...r, [field]: value } : r));
  }, []);

  const removeRequirement = useCallback((idx: number) => {
    setRequirements((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  // ─── Compute recommendations ───────────────────────────
  const handleCompute = useCallback(async () => {
    if (!requirements.length || !startDate || !endDate) {
      setError("Please add at least one skill requirement and set the date range.");
      return;
    }
    setComputing(true);
    setError("");
    setResults(null);
    setSelectedCandidates({});

    try {
      const res = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requirements, startDate, endDate, weights, difficulty }),
      });
      if (!res.ok) throw new Error("Failed");
      const data: ApiResponse = await res.json();
      setResults(data);
    } catch {
      setError("Failed to compute recommendations. Please try again.");
    } finally {
      setComputing(false);
    }
  }, [requirements, startDate, endDate, weights, difficulty]);

  // ─── Select candidate per role ─────────────────────────
  const toggleCandidate = useCallback((skillName: string, employeeId: string) => {
    setSelectedCandidates((prev) => {
      const next = { ...prev };
      if (next[skillName] === employeeId) delete next[skillName];
      else next[skillName] = employeeId;
      return next;
    });
  }, []);

  // ─── Assign selected to Gantt ──────────────────────────
  const handleAssign = useCallback(async () => {
    if (!results || !Object.keys(selectedCandidates).length) return;
    setAssigning(true);
    setAssignSuccess("");

    try {
      for (const [skillName, employeeId] of Object.entries(selectedCandidates)) {
        const result = results.results.find((r) => r.skillName === skillName);
        await fetch("/api/assignments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId,
            projectId: null,
            type: "PROJECT",
            startDate: results.period.startDate,
            endDate: results.period.endDate,
            notes: `[Smart Assign] ${result?.roleName || skillName}`,
          }),
        });
      }
      setAssignSuccess(`${Object.keys(selectedCandidates).length} assignments created successfully.`);
    } catch {
      setError("Failed to create assignments.");
    } finally {
      setAssigning(false);
    }
  }, [results, selectedCandidates]);

  if (loading) return (
    <div className="p-6">
      <h1 className="text-xl font-bold text-primary mb-4">Smart Recommend</h1>
      <div className="h-64 animate-pulse rounded-lg surface-subtle" />
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {/* TOOLBAR */}
      <div className="px-6 py-4 shrink-0" style={{ borderBottom: "1px solid var(--border)", background: "var(--bg-sidebar)" }}>
        <h1 className="text-lg font-bold text-primary">Smart Recommend</h1>
        <p className="text-xs text-muted">Find the best team for your project based on skills, availability, and workload.</p>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Requirements */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1">Import from Auftrag</label>
                <select value={selectedAuftrag} onChange={(e) => handleAuftragSelect(e.target.value)} className="input-theme">
                  <option value="">— Select Auftrag to auto-extract —</option>
                  {auftraege.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.auftragNr} — {a.projektname || a.projektort} {a.schwierigkeitsgrad ? `(${a.schwierigkeitsgrad})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pt-5"><span className="text-xs text-muted">or add manually below</span></div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-muted uppercase tracking-wider">Skill requirements</label>
                <button onClick={addRequirement} className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium transition-colors">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                  Add skill
                </button>
              </div>
              {requirements.length === 0 && (
                <div className="rounded-lg px-4 py-8 text-center text-sm text-muted" style={{ border: "1px dashed var(--border)" }}>
                  Select an Auftrag above or add skills manually
                </div>
              )}
              <div className="space-y-2">
                {requirements.map((req, idx) => (
                  <div key={idx} className="flex items-center gap-2 rounded-lg px-3 py-2 surface border-theme">
                    <select value={req.skillName} onChange={(e) => updateRequirement(idx, "skillName", e.target.value)} className="input-theme flex-1">
                      <option value="">Select skill...</option>
                      {skills.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                    </select>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-muted">Min</span>
                      <select value={req.minRating} onChange={(e) => updateRequirement(idx, "minRating", parseInt(e.target.value))} className="input-theme w-14">
                        {[1,2,3,4,5].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <input value={req.roleName || ""} onChange={(e) => updateRequirement(idx, "roleName", e.target.value)} placeholder="Role name (optional)" className="input-theme w-40" />
                    <button onClick={() => removeRequirement(idx)} className="p-1 text-muted hover:text-red-500 transition-colors">
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Config */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1">Project period</label>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="input-theme" />
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="input-theme" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1">Project difficulty</label>
              <div className="flex rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)" }}>
                {(["leicht", "mittel", "hoch"] as const).map((d) => (
                  <button key={d} onClick={() => setDifficulty(d)}
                    className="flex-1 px-3 py-2 text-sm font-medium capitalize transition-colors"
                    style={difficulty === d ? { background: "#2563eb", color: "#fff" } : { background: "var(--bg-elevated)", color: "var(--text-secondary)" }}
                    onMouseEnter={e => { if (difficulty !== d) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
                    onMouseLeave={e => { if (difficulty !== d) (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-elevated)"; }}
                  >{d}</button>
                ))}
              </div>
            </div>

            <div>
              <button onClick={() => setShowWeights(!showWeights)}
                className="flex items-center gap-1 text-xs font-semibold text-muted uppercase tracking-wider mb-2 hover:text-secondary transition-colors">
                <svg className={`h-3 w-3 transition-transform ${showWeights ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
                Adjust weights
              </button>
              {showWeights && (
                <div className="space-y-2 rounded-lg p-3 surface-subtle border-theme">
                  {(Object.entries(weights) as [keyof WeightConfig, number][]).map(([key, val]) => (
                    <div key={key} className="flex items-center gap-2">
                      <span className="text-xs text-muted w-20 capitalize">{key}</span>
                      <input type="range" min={0} max={100} step={5} value={val}
                        onChange={(e) => setWeights((prev) => ({ ...prev, [key]: parseInt(e.target.value) }))}
                        className="flex-1" />
                      <span className="text-xs font-medium text-secondary w-8 text-right">{val}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button onClick={handleCompute} disabled={computing || !requirements.length || !startDate || !endDate}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 transition-colors">
              {computing ? "Computing..." : "Find best team"}
            </button>
          </div>
        </div>

        {error && <div className="rounded-lg border border-red-200 dark:border-red-800/50 bg-red-100 dark:bg-red-950/80 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}
        {assignSuccess && <div className="rounded-lg border border-green-200 dark:border-green-800/50 bg-green-100 dark:bg-green-950/80 px-4 py-3 text-sm text-green-700 dark:text-green-300">{assignSuccess}</div>}

        {/* RESULTS */}
        {results && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-primary">Recommendations</h2>
                <p className="text-xs text-muted">{results.period.days} days project period</p>
              </div>
              {Object.keys(selectedCandidates).length > 0 && (
                <button onClick={handleAssign} disabled={assigning}
                  className="flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  {assigning ? "Assigning..." : `Assign ${Object.keys(selectedCandidates).length} to Gantt`}
                </button>
              )}
            </div>

            {results.results.map((result) => (
              <div key={result.skillName} className="rounded-xl overflow-hidden surface border-theme">
                <div className="flex items-center justify-between px-4 py-3" style={{ background: "var(--bg-subtle)", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div>
                    <span className="text-sm font-semibold text-primary">{result.roleName}</span>
                    <span className="ml-2 text-xs text-muted">Skill: {result.skillName} (min {result.minRating})</span>
                  </div>
                  <span className="text-xs text-muted">{result.candidates.length} candidates</span>
                </div>
                {result.warning && (
                  <div className="px-4 py-2 bg-amber-100 dark:bg-amber-950/80 text-xs text-amber-700 dark:text-amber-300" style={{ borderBottom: "1px solid #fde68a" }}>{result.warning}</div>
                )}
                <div>
                  {result.candidates.length === 0 && (
                    <div className="px-4 py-6 text-center text-sm text-muted">No matching candidates found</div>
                  )}
                  {result.candidates.slice(0, 8).map((c, ci) => {
                    const isSelected = selectedCandidates[result.skillName] === c.employeeId;
                    const isTop = ci === 0;
                    return (
                      <div key={c.employeeId}
                        onClick={() => toggleCandidate(result.skillName, c.employeeId)}
                        className="flex items-center gap-4 px-4 py-3 cursor-pointer transition-colors"
                        style={{ borderBottom: "1px solid var(--border-subtle)", background: isSelected ? "var(--nav-active-bg)" : undefined }}
                        onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLDivElement).style.background = "var(--nav-hover-bg)"; }}
                        onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLDivElement).style.background = ""; }}
                      >
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${isTop ? "bg-blue-600 text-white" : ""}`}
                          style={!isTop ? { background: "var(--bg-muted)", color: "var(--text-muted)" } : {}}>
                          {ci + 1}
                        </div>
                        <div className="min-w-[140px]">
                          <div className="text-sm font-semibold text-primary">{c.employeeName}</div>
                          <div className="text-[10px] text-muted">{c.position || "—"}</div>
                        </div>
                        <div className="flex-1 max-w-[200px]">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: "var(--bg-muted)" }}>
                              <div className="h-full rounded-full transition-all" style={{ width: `${c.totalScore}%`, backgroundColor: scoreColor(c.totalScore) }} />
                            </div>
                            <span className="text-sm font-bold text-primary w-8 text-right">{c.totalScore}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 text-[10px] text-muted shrink-0">
                          <span title="Skill"><span className="font-medium text-secondary">S</span> {c.breakdown.skill}</span>
                          <span title="Availability"><span className="font-medium text-secondary">A</span> {c.breakdown.availability}</span>
                          <span title="Workload"><span className="font-medium text-secondary">W</span> {c.breakdown.workload}</span>
                          <span title="Difficulty"><span className="font-medium text-secondary">D</span> {c.breakdown.difficulty}</span>
                        </div>
                        <div className="shrink-0">
                          <span className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-md text-xs font-bold px-1.5 ${c.rating >= 4 ? "bg-blue-100 text-blue-800" : ""}`}
                            style={c.rating < 4 ? { background: "var(--bg-muted)", color: "var(--text-secondary)" } : {}}>
                            {c.ratingLabel || c.rating}
                          </span>
                        </div>
                        <div className="text-[10px] text-muted shrink-0 w-20 text-right">
                          {c.freeDays}/{c.projectDays}d free<br />{c.activeProjects} projects
                        </div>
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${isSelected ? "border-blue-600 bg-blue-600" : ""}`}
                          style={!isSelected ? { borderColor: "var(--border)" } : {}}>
                          {isSelected && (
                            <svg className="h-3 w-3 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                            </svg>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
