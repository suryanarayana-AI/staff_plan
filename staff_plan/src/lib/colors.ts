// Palet warna untuk membedakan baris Auftrag di tabel.
// Dipakai saat extract PDF: setiap project baru dapat warna unik (tidak sama
// dengan project lain yang sudah tersimpan di DB maupun yang sedang di-batch).
//
// Hex string disimpan ke `Auftrag.rowColor`. Port verbatim dari webapp
// (web/src/lib/colors.ts) — algoritma identik untuk hasil yang konsisten
// dengan workflow webapp.

/**
 * Warna yang DILARANG untuk generated rowColor — biasanya karena reserved
 * untuk semantic UI lain (mis. #FF0000 untuk indikator error/danger,
 * #FFFF00 untuk highlight/warning yang sangat jelas). Sistem otomatis
 * skip warna ini di palette + treat sebagai "used" supaya generator
 * farthest-point sampling juga menjauh dari warna ini.
 */
export const FORBIDDEN_PROJECT_COLORS: readonly string[] = [
  "#FFFF00", // pure yellow — reserved untuk highlight UI
  "#FF0000", // pure red — reserved untuk error/danger
];

export const PROJECT_COLOR_PALETTE: readonly string[] = [
  "#F97316", // orange
  "#EF4444", // red
  "#EC4899", // pink
  "#D946EF", // fuchsia
  "#A855F7", // purple
  "#8B5CF6", // violet
  "#6366F1", // indigo
  "#3B82F6", // blue
  "#0EA5E9", // sky
  "#06B6D4", // cyan
  "#14B8A6", // teal
  "#10B981", // emerald
  "#22C55E", // green
  "#84CC16", // lime
  "#EAB308", // yellow
  "#F59E0B", // amber
  "#FB7185", // rose
  "#A3E635", // light lime
  "#34D399", // mint
  "#60A5FA", // light blue
  "#C084FC", // light purple
  "#F472B6", // light pink
  "#FBBF24", // golden
  "#4ADE80", // soft green
  "#2DD4BF", // soft teal
  "#7DD3FC", // pale sky
  "#FCA5A5", // pale red
  "#FDBA74", // pale orange
  "#BEF264", // pale lime
  "#E879F9", // magenta
] as const;

// ── Utilities ────────────────────────────────────────────────────────────────

function normalizeHex(c: string): string {
  return c.trim().toUpperCase();
}

function hexToRgb(hex: string): [number, number, number] {
  const m = normalizeHex(hex).replace("#", "").match(/^([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/);
  if (!m) return [0, 0, 0];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

/**
 * Perceptual color distance — "redmean" formula. Lebih baik dari Euclidean
 * murni karena memperhitungkan sensitivitas mata yang berbeda tiap channel.
 * Ref: https://www.compuphase.com/cmetric.htm
 *
 * Range nilai: 0 (identik) sampai ~768 (hitam vs putih).
 */
function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  const rmean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(
    (2 + rmean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rmean) / 256) * db * db
  );
}

function minDistance(
  candidate: [number, number, number],
  usedRgb: ReadonlyArray<[number, number, number]>
): number {
  if (usedRgb.length === 0) return Infinity;
  let m = Infinity;
  for (const u of usedRgb) {
    const d = colorDistance(candidate, u);
    if (d < m) m = d;
  }
  return m;
}

/**
 * Generate kandidat warna di "vibrant zone" — saturasi 55-85, lightness 45-70.
 * Pakai golden-angle (137.508°) untuk distribusi hue yang merata,
 * dikombinasikan dengan variasi S/L supaya kandidatnya tersebar di 3D space
 * RGB, bukan cuma di satu ring.
 */
function generateCandidates(count: number, seed: number): string[] {
  const out: string[] = [];
  const GOLDEN_ANGLE = 137.508;
  const sVals = [70, 80, 60, 75, 65, 85];
  const lVals = [55, 50, 65, 60, 45, 70];
  for (let i = 0; i < count; i++) {
    const h = ((i + seed) * GOLDEN_ANGLE) % 360;
    const s = sVals[i % sVals.length];
    const l = lVals[Math.floor(i / sVals.length) % lVals.length];
    out.push(hslToHex(h, s, l));
  }
  return out;
}

function pickFarthest(
  candidates: string[],
  usedRgb: ReadonlyArray<[number, number, number]>
): string {
  if (candidates.length === 0) return hslToHex(Math.random() * 360, 70, 55);
  if (usedRgb.length === 0) return candidates[0];
  let best = candidates[0];
  let bestDist = -1;
  for (const c of candidates) {
    const rgb = hexToRgb(c);
    const d = minDistance(rgb, usedRgb);
    if (d > bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Pilih satu warna unik yang **paling jauh** secara perseptual dari semua
 * `used`. Algoritma 2-tahap:
 *   1. Selama palet curated belum habis → pilih palette color yang minimum
 *      distance-nya paling besar terhadap used (farthest-point sampling).
 *   2. Saat palet habis → generate ratusan kandidat di vibrant zone
 *      (golden-angle hue + variasi S/L), lalu pilih farthest. Hasilnya
 *      unlimited & selalu warna yang paling renggang dari yang sudah ada.
 */
export function pickUniqueColor(used: Iterable<string>): string {
  const usedSet = new Set<string>();
  for (const c of used) if (c) usedSet.add(normalizeHex(c));

  const forbiddenSet = new Set(FORBIDDEN_PROJECT_COLORS.map(normalizeHex));
  const skipSet = new Set([...usedSet, ...forbiddenSet]);
  const avoidRgb = [
    ...Array.from(usedSet).map((h) => hexToRgb(h)),
    ...FORBIDDEN_PROJECT_COLORS.map((h) => hexToRgb(h)),
  ];

  const unusedPalette = PROJECT_COLOR_PALETTE.filter(
    (c) => !skipSet.has(normalizeHex(c))
  );
  if (unusedPalette.length > 0) {
    return pickFarthest([...unusedPalette], avoidRgb);
  }

  const seed = Math.floor(Math.random() * 1000);
  const candidates = generateCandidates(384, seed).filter(
    (c) => !skipSet.has(normalizeHex(c))
  );
  return pickFarthest(candidates, avoidRgb);
}

/** Alokasikan `count` warna unik sekaligus. Warna yang sudah dialokasikan
 *  dalam batch ini juga dianggap "used". */
export function pickUniqueColors(used: Iterable<string>, count: number): string[] {
  const seen = new Set<string>();
  for (const c of used) if (c) seen.add(normalizeHex(c));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const c = pickUniqueColor(seen);
    seen.add(normalizeHex(c));
    out.push(c);
  }
  return out;
}
