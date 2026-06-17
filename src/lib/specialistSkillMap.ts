// ─── Pemetaan field specialist* Auftrag → nama Skill ─────────────────────────
//
// Satu sumber kebenaran untuk: (a) halaman /recommend, (b) engine staffing nanti
// (seed komposisi tim & pemilihan absorber per tipe specialist). Sengaja plain
// module (tanpa "use client") supaya bisa diimpor route server maupun komponen
// client.
//
// Sebelumnya peta ini terjebak (non-export) di dalam recommend/page.tsx dan
// LUPA specialistLantai. specialistLantai → "Decken" mengikuti seed-all.py
// ({"roleName": "Lantai", "skill": "Decken"}). Nama skill harus PERSIS sama
// dengan Skill.name di katalog, kalau tidak matching gagal senyap.

/** Tujuh field specialist* pada model Auftrag (selaras specialistOptions.ts). */
export const SPECIALIST_FIELD_KEYS = [
  "specialistAtap",
  "specialistFenster",
  "specialistUmgebung",
  "specialistTangga",
  "specialistStahl",
  "specialistPipa",
  "specialistLantai",
] as const;

export type SpecialistFieldKey = (typeof SPECIALIST_FIELD_KEYS)[number];

export const AUFTRAG_SKILL_MAP: Record<SpecialistFieldKey, { skillName: string; minRating: number }> = {
  specialistAtap:     { skillName: "Dach", minRating: 3 },
  specialistFenster:  { skillName: "Fenster", minRating: 3 },
  specialistUmgebung: { skillName: "3D Terrain / Umgebung", minRating: 3 },
  specialistTangga:   { skillName: "Treppe", minRating: 3 },
  specialistStahl:    { skillName: "Stahlkonstruktion", minRating: 3 },
  specialistPipa:     { skillName: "Leitungen", minRating: 3 },
  specialistLantai:   { skillName: "Decken", minRating: 3 },
};

/** Specialist field → tipe SpecialistType (untuk engine staffing & candidatePool). */
export const FIELD_TO_SPECIALIST: Record<SpecialistFieldKey, string> = {
  specialistAtap: "ATAP",
  specialistFenster: "FENSTER",
  specialistUmgebung: "UMGEBUNG",
  specialistTangga: "TANGGA",
  specialistStahl: "STAHL",
  specialistPipa: "PIPA",
  specialistLantai: "LANTAI",
};

/** Nama Skill → SpecialistType (kebalikan AUFTRAG_SKILL_MAP), untuk menebak
 *  spesialisasi seorang employee dari skill tertinggi yang ia punya. */
export const SKILLNAME_TO_SPECIALIST: Record<string, string> = Object.fromEntries(
  (Object.keys(AUFTRAG_SKILL_MAP) as SpecialistFieldKey[]).map((k) => [
    AUFTRAG_SKILL_MAP[k].skillName,
    FIELD_TO_SPECIALIST[k],
  ]),
);
