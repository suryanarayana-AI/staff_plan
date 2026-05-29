// Preset opsi untuk Specialist fields — dropdown di edit panel SlideOver.
// Port 100% dari webapp/web/src/lib/specialistOptions.ts.
// Field tetap bisa di-isi manual (free text) lewat ComboboxInput; preset di
// sini hanya saran cepat.

const FASSAD = ["Fassad Custom", "Fassad Typical"] as const;

export const SPECIALIST_OPTIONS: Record<string, readonly string[]> = {
  // Field keys mapped ke nama field Auftrag staff_plan (`specialist*` prefix).
  specialistAtap:      ["Struktur atap dan Kandang", "Kulit Atap dan Dak beton"],
  specialistFenster:   FASSAD,
  specialistUmgebung:  ["Terrain DGM, standar 4 meter", "Terrain parimeter luas / lengkap / Höhenkoten"],
  specialistTangga:    ["Tangga Custom", "Tangga Normal"],
  specialistStahl:     ["Kontruksi baja H", "Kontruksi baja tower listrik"],
  specialistPipa:      ["Pipa 5cm <", "Pipa alle dan pipa 2cm <"],
  specialistLantai:    ["Ruangan Typical", "Ruangan Custom"],
};

/** Helper: cek apakah suatu field key adalah specialist field. */
export function isSpecialistKey(key: string): boolean {
  return key in SPECIALIST_OPTIONS;
}
