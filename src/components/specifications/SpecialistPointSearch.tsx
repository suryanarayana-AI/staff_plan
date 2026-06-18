"use client";

import { useMemo, useRef, useState } from "react";
import { LABEL_COLORS, RATING_COLORS } from "@/lib/matrix-utils";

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
  year: number;
  rating: number;
  ratingLabel: string;
};

const LEGEND_ITEMS = [
  {
    key: "1",
    label: "Selanjutnya",
    projectUse: "Tidak berpartisipasi dalam proyek aktif",
    experienceProject: "0 Projekte",
    experienceTime: "0",
    description: "Latihan, melalui proyek latihan atau latihan.",
  },
  {
    key: "2",
    label: "Dalam proses",
    projectUse: "Ikut Projek dengan hati-hati",
    experienceProject: "min. 1 Projek",
    experienceTime: "min. 1 bulan",
    description: "Pelatihan dasar selesai, dapat membantu proyek dengan pengawasan.",
  },
  {
    key: "3",
    label: "Sudah Bisa",
    projectUse: "Ikut Projek, membuat konstruksi secara mandiri",
    experienceProject: "min. 5 Projek",
    experienceTime: "min. 6 bulan",
    description: "Dapat secara mandiri memutuskan alat mana yang akan digunakan dan menggunakannya untuk memodelkan objek.",
  },
  {
    key: "4",
    label: "Sudah Bisa",
    projectUse: "Pekerjaan dan Team work projek",
    experienceProject: "min. 20 Projek",
    experienceTime: "min. 18 bulan",
    description: "Spesialis wiraswasta, hanya membantu dalam proyek Anda sendiri dan dapat melakukan kontrol.",
  },
  {
    key: "5",
    label: "Sudah Bisa",
    projectUse: "Pekerjaan dan Team work projek",
    experienceProject: "min. 30 Projek",
    experienceTime: "min. 24 bulan",
    description: "Spesialis untuk pertanyaan yang tersedia, dapat menjawab pertanyaan tanpa berpikir panjang, menjaga karyawan lain, dan mengevaluasi karyawan.",
  },
  {
    key: "M",
    label: "Sudah Bisa",
    projectUse: "Meeting, Pekerjaan dan Team work projek",
    experienceProject: "min. 30 Projek",
    experienceTime: "min. 24 bulan",
    description: "Menguasai atau Master: bertanggung jawab atas aliran informasi di daerahnya, harus mendidik dirinya sendiri dan bertanggung jawab untuk pelatihan lebih lanjut dari para spesialis, dapat mengevaluasi dan mengklasifikasikan karyawan lain.",
  },
  {
    key: "W",
    label: "Sudah Bisa",
    projectUse: "Meeting, Pekerjaan dan Team work projek",
    experienceProject: "min. 30 Projek",
    experienceTime: "min. 24 bulan",
    description: "Wakil Master: harus melakukan semua yang dapat dilakukan oleh Master dan bertanggung jawab atas pekerjaan ini tanpa kehadiran Master.",
  },
] as const;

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
  activeYear,
}: {
  skills: SkillOption[];
  activeYear: number;
}) {
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedLegendKey, setSelectedLegendKey] = useState<(typeof LEGEND_ITEMS)[number]["key"] | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const searchSeqRef = useRef(0);

  const sortedSkills = useMemo(
    () => [...skills].sort((a, b) => getSkillLabel(a).localeCompare(getSkillLabel(b))),
    [skills],
  );

  const selectedSkill = useMemo(
    () => sortedSkills.find((skill) => skill.id === selectedSkillId) ?? null,
    [selectedSkillId, sortedSkills],
  );

  const selectedLegend = useMemo(
    () => LEGEND_ITEMS.find((item) => item.key === selectedLegendKey) ?? null,
    [selectedLegendKey],
  );

  async function handleSearch() {
    if (!selectedSkillId || selectedPoint === null) return;
    const searchSeq = searchSeqRef.current + 1;
    searchSeqRef.current = searchSeq;
    setLoading(true);
    setError("");
    setResults([]);

    const params = new URLSearchParams({
      skillId: selectedSkillId,
      point: String(selectedPoint),
      year: String(activeYear),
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
    <div className="flex h-full min-h-0 flex-col gap-2 p-2">
      <section className="rounded-lg border-theme surface">
          <div className="px-3 pb-3 pt-3">
            <label className="block text-xs font-medium text-secondary" htmlFor="specialist-filter-skill">
              Specialist
            </label>
            <select
              id="specialist-filter-skill"
              value={selectedSkillId}
              onChange={(e) => {
                setSelectedSkillId(e.target.value);
                setResults([]);
                setError("");
              }}
              className="mt-1 w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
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

            <label className="mt-3 block text-xs font-medium text-secondary" htmlFor="specialist-filter-point">
              Point
            </label>
            <select
              id="specialist-filter-point"
              value={selectedPoint ?? ""}
              onChange={(e) => {
                setSelectedPoint(e.target.value ? Number(e.target.value) : null);
                setResults([]);
                setError("");
              }}
              className="mt-1 w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
              style={{
                border: "1px solid var(--input-border)",
                background: "var(--input-bg)",
                color: "var(--input-text)",
              }}
            >
              <option value="">Pilih point</option>
              {[1, 2, 3, 4, 5].map((point) => (
                <option key={point} value={point}>
                  {point}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleSearch}
              disabled={!selectedSkillId || selectedPoint === null || loading}
              className="mt-3 h-9 w-full rounded-md bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {loading ? "Searching..." : "Search"}
            </button>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-primary">Results ({results.length})</h4>
              </div>
              <p className="mt-1 text-xs text-muted">
                {selectedSkill && selectedPoint !== null
                  ? `Staff with point ${selectedPoint} in the selected specialty for ${activeYear}.`
                  : "Pilih specialist dan point untuk melihat staff."}
              </p>

              {error && (
                <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300">
                  {error}
                </div>
              )}

              {!loading && !error && selectedSkill && selectedPoint !== null && (
                <div className="mt-3 max-h-64 overflow-y-auto pr-1">
                  {results.length > 0 ? (
                    <div className="space-y-1">
                      {results.map((result) => (
                        <div
                          key={`${result.employeeId}:${result.skillId}`}
                          className="flex items-center gap-2 rounded-md px-2 py-1.5"
                          style={{ border: "1px solid var(--border-subtle)", background: "var(--bg-subtle)" }}
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                            {result.employeeName.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-primary">{result.employeeName}</div>
                            <div className="truncate text-[10px] text-muted">{result.position || "No position"}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md px-3 py-4 text-center text-xs text-muted surface-subtle">
                      Tidak ada staff untuk point ini.
                    </div>
                  )}
                </div>
              )}

              {selectedSkill && selectedPoint !== null && !loading && !error && (
                <div className="mt-3 text-xs font-medium text-green-600 dark:text-green-400">
                  Matched employees: {results.length}
                </div>
              )}
            </div>
          </div>
      </section>

      <section className="rounded-lg border-theme surface">
        <button
          type="button"
          onClick={() => setLegendOpen((value) => !value)}
          className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
          aria-expanded={legendOpen}
        >
          <h4 className="text-sm font-semibold text-primary">Legend</h4>
          <svg
            className={`h-4 w-4 shrink-0 text-muted transition-transform ${legendOpen ? "" : "rotate-180"}`}
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
          </svg>
        </button>

        <div className="border-t-theme px-3 pb-3 pt-3">
          <div className="grid grid-cols-7 gap-1">
            {LEGEND_ITEMS.map((item) => {
              const isNumberRating = item.key !== "M" && item.key !== "W";
              const color = isNumberRating
                ? RATING_COLORS[Number(item.key)]
                : LABEL_COLORS[item.key];
              const active = selectedLegendKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSelectedLegendKey(item.key)}
                  className="min-w-0 rounded-md p-0.5 text-center transition-all"
                  style={{
                    outline: active ? "2px solid #60A5FA" : "1px solid transparent",
                    outlineOffset: active ? "2px" : "0",
                  }}
                  title={`Tahapan ${item.key}: ${item.label}`}
                >
                  <div
                    className="flex h-8 items-center justify-center rounded-md text-sm font-bold"
                    style={{ backgroundColor: color.bg, color: color.text }}
                  >
                    {item.key}
                  </div>
                  <div className="mt-1 truncate text-[8px] text-muted">{item.label}</div>
                </button>
              );
            })}
          </div>

          {legendOpen && selectedLegend && (
            <div
              className="mt-4 rounded-md p-3 text-xs"
              style={{ border: "1px solid var(--border-subtle)", background: "var(--bg-subtle)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-primary">
                  Tahapan {selectedLegend.key}
                  <span className="ml-2 font-medium text-muted">{selectedLegend.label}</span>
                </div>
              </div>
              <dl className="mt-3 space-y-2">
                <div>
                  <dt className="font-semibold text-secondary">Digunakan Dalam Projek</dt>
                  <dd className="mt-0.5 leading-relaxed text-muted">{selectedLegend.projectUse}</dd>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <dt className="font-semibold text-secondary">Pengalaman/Projek</dt>
                    <dd className="mt-0.5 text-muted">{selectedLegend.experienceProject}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-secondary">Pengalaman/Waktu</dt>
                    <dd className="mt-0.5 text-muted">{selectedLegend.experienceTime}</dd>
                  </div>
                </div>
                <div>
                  <dt className="font-semibold text-secondary">Keterangan</dt>
                  <dd className="mt-0.5 leading-relaxed text-muted">{selectedLegend.description}</dd>
                </div>
              </dl>
            </div>
          )}
          {legendOpen && !selectedLegend && (
            <div
              className="mt-4 rounded-md px-3 py-4 text-center text-xs text-muted"
              style={{ border: "1px solid var(--border-subtle)", background: "var(--bg-subtle)" }}
            >
              Pilih salah satu tahapan untuk melihat detail.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
