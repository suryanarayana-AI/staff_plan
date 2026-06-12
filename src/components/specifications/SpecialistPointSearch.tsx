"use client";

import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

type SkillOption = {
  id: string;
  name: string;
  category?: string | null;
  group?: string | null;
};

type SearchResult = {
  employeeId: string;
  employeeName: string;
  position: string;
  skillId: string;
  skillName: string;
  skillGroup: string;
  rating: number;
  ratingLabel: string;
};

function getSkillGroup(skill: SkillOption): string {
  return skill.group ?? skill.category ?? "";
}

function getSkillLabel(skill: SkillOption): string {
  const group = getSkillGroup(skill).trim();
  if (!group || group === skill.name) return skill.name;
  return `${group} - ${skill.name}`;
}

export default function SpecialistPointSearch({
  skills,
}: {
  skills: SkillOption[];
}) {
  const [open, setOpen] = useState(false);
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const searchSeqRef = useRef(0);

  const sortedSkills = useMemo(
    () => [...skills].sort((a, b) => getSkillLabel(a).localeCompare(getSkillLabel(b))),
    [skills],
  );

  const selectedSkill = useMemo(
    () => sortedSkills.find((skill) => skill.id === selectedSkillId) ?? null,
    [selectedSkillId, sortedSkills],
  );

  async function handlePointClick(point: number) {
    if (!selectedSkillId) return;
    const searchSeq = searchSeqRef.current + 1;
    searchSeqRef.current = searchSeq;
    setSelectedPoint(point);
    setLoading(true);
    setError("");
    setResults([]);

    const params = new URLSearchParams({
      skillId: selectedSkillId,
      point: String(point),
    });

    try {
      const res = await fetch(`/api/employee-skills/search?${params.toString()}`);
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Search failed.");
      }
      if (searchSeqRef.current === searchSeq) {
        setResults(Array.isArray(payload.results) ? payload.results : []);
      }
    } catch (err) {
      if (searchSeqRef.current === searchSeq) {
        const message = err instanceof Error ? err.message : "Search failed.";
        setResults([]);
        setError(message);
      }
    } finally {
      if (searchSeqRef.current === searchSeq) setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Skill Filter"
        aria-label="Open specialist point filter"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors"
        style={{
          borderColor: selectedPoint !== null ? "#2563eb" : "var(--border)",
          background: selectedPoint !== null ? "rgba(37, 99, 235, 0.12)" : "var(--bg-elevated)",
          color: selectedPoint !== null ? "#2563eb" : "var(--text-secondary)",
        }}
      >
        <svg
          className="h-3.5 w-3.5"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 01-.659 1.591l-5.432 5.432a2.25 2.25 0 00-.659 1.591v2.927a2.25 2.25 0 01-1.244 2.013l-2.25 1.125A.75.75 0 019.75 19.82v-5.388a2.25 2.25 0 00-.659-1.591L3.659 7.409A2.25 2.25 0 013 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0112 3z"
          />
        </svg>
        <span>Skill Filter</span>
      </button>

      {open && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="specialist-point-search-title"
        >
          <button
            type="button"
            aria-label="Close specialist point search"
            className="absolute inset-0 cursor-default"
            style={{
              background: "rgba(3, 7, 18, 0.55)",
              backdropFilter: "blur(7px)",
            }}
            onClick={() => setOpen(false)}
          />
          <div
            className="relative flex w-full max-w-[820px] flex-col rounded-xl p-6 shadow-2xl"
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
              color: "var(--text-primary)",
              height: "min(760px, calc(100vh - 48px))",
            }}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="specialist-point-search-title" className="text-sm font-semibold">
                  Specialist Point Search
                </h3>
                <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
                  Filter staff berdasarkan specialist dan point skill.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors"
                style={{
                  border: "1px solid var(--border)",
                  color: "var(--text-secondary)",
                }}
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <label
              className="mt-3 block text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              Specialist
            </label>
            <select
              value={selectedSkillId}
              onChange={(e) => {
                setSelectedSkillId(e.target.value);
                setSelectedPoint(null);
                setResults([]);
                setError("");
              }}
              className="mt-1 w-full rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
              style={{
                border: "1px solid var(--input-border)",
                background: "var(--input-bg)",
                color: "var(--input-text)",
              }}
            >
              <option value="">Pilih specialist</option>
              {sortedSkills.map((skill) => (
                <option key={skill.id} value={skill.id}>
                  {getSkillLabel(skill)}
                </option>
              ))}
            </select>

            <div className="mt-3 flex items-center justify-between">
              <div
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Point
              </div>
              {selectedPoint !== null && (
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Point {selectedPoint}
                </div>
              )}
            </div>
            <div className="mt-1 grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((point) => {
                const active = selectedPoint === point;
                return (
                  <button
                    key={point}
                    type="button"
                    onClick={() => handlePointClick(point)}
                    disabled={!selectedSkillId}
                    className="h-9 rounded-md text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    style={
                      active
                        ? { background: "#2563eb", color: "#fff" }
                        : {
                            border: "1px solid var(--border)",
                            background: "var(--bg-subtle)",
                            color: "var(--text-secondary)",
                          }
                    }
                  >
                    {point}
                  </button>
                );
              })}
            </div>

            <div
              className="mt-4 flex min-h-0 flex-1 flex-col rounded-lg p-4"
              style={{
                background: "rgba(0, 0, 0, 0.08)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {selectedSkill && selectedPoint !== null ? (
                <>
                  <div className="text-xs font-semibold">
                    Point {selectedPoint} - {getSkillLabel(selectedSkill)}
                  </div>
                  <div className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                    {loading ? "Loading..." : `${results.length} staff found`}
                  </div>

                  {error && (
                    <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-700">
                      {error}
                    </div>
                  )}

                  {!loading && !error && (
                    <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
                      {results.length > 0 ? (
                        <div className="space-y-1">
                          {results.map((result) => (
                            <div
                              key={`${result.employeeId}:${result.skillId}`}
                              className="rounded-md px-3 py-2"
                              style={{ background: "var(--bg-elevated)" }}
                            >
                              <div className="text-sm font-medium">{result.employeeName}</div>
                              {result.position && (
                                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                                  {result.position}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div
                          className="flex h-full items-center justify-center py-4 text-center text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          Tidak ada staff untuk point ini.
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div
                  className="flex flex-1 items-center justify-center py-5 text-center text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  Pilih specialist dan point.
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
