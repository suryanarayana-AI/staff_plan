/**
 * Sort configuration untuk tabel Auftraege — type-aware comparator + per-status
 * default. Port konsep dari webapp (web/src/lib/sortConfig.ts), diadaptasi ke
 * field staff_plan (nama Jerman) + tipe data Auftrag.
 *
 * Comparator type-aware:
 *   - DATE   → parse ISO string ke timestamp (string compare salah untuk tanggal)
 *   - NUMBER → numeric compare
 *   - STRING → localeCompare numeric (natural sort: 61_3296_2 < 61_3296_10)
 *
 * Empty value (null / "" / "-") selalu di-push ke akhir, terlepas arah sort,
 * supaya tidak ganggu scanning.
 */

import type { Auftrag } from "@/types";

export type SortDir = "asc" | "desc";
export type SortState = { field: string; dir: SortDir };

const DATE_KEYS = new Set<string>([
  "aufnahmeVon", "aufnahmeBis", "datenToAsia", "datenFromAsia",
  "datenabgabe", "tanggalMulai", "completedAt", "piUploadedAt",
  "createdAt", "updatedAt",
]);

const NUMBER_KEYS = new Set<string>([
  "budgetBL", "budgetPL", "budgetDS", "budgetMMU", "budget3D", "budget2D",
  "hoursTotal", "collum", "timeNeeded", "kelebihan", "spareRegister", "selisihMulai",
]);

export function getColumnType(key: string): "date" | "number" | "string" {
  if (DATE_KEYS.has(key)) return "date";
  if (NUMBER_KEYS.has(key)) return "number";
  return "string";
}

function isEmpty(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  const s = String(v).trim();
  return s === "" || s === "-";
}

function localDateOnly(value: string | Date | null | undefined): Date | null {
  if (value == null) return null;

  // Prisma DateTime di server = objek Date (bukan string ISO seperti di client).
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }

  const raw = String(value).trim();
  if (!raw) return null;

  const bareIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (bareIso) {
    const d = new Date(Number(bareIso[1]), Number(bareIso[2]) - 1, Number(bareIso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function stepDate(date: Date, direction: 1 | -1): void {
  date.setDate(date.getDate() + direction);
}

function isWeekend(date: Date): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

/** Selisih HARI KERJA (tanpa weekend) dari startValue ke endValue, bertanda. */
export function businessDayDiff(startValue: string | Date | null | undefined, endValue: string | Date | null | undefined): number | null {
  if (!startValue || !endValue) return null;

  const start = localDateOnly(startValue);
  const end = localDateOnly(endValue);

  if (!start || !end) return null;
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  if (start.getTime() === end.getTime()) return 0;

  const direction: 1 | -1 = end.getTime() > start.getTime() ? 1 : -1;
  const cursor = new Date(start);
  let days = 0;

  while (cursor.getTime() !== end.getTime()) {
    stepDate(cursor, direction);
    if (!isWeekend(cursor)) days += direction;
  }

  return days;
}

export function getSelisihMulaiDays(a: Auftrag): number | null {
  return businessDayDiff(a.datenToAsia, a.tanggalMulai);
}

export function getSpareRegisterDays(a: Auftrag): number | null {
  return getSelisihMulaiDays(a);
}

/**
 * Compare dua Auftrag berdasarkan field + arah. Empty selalu ke akhir.
 */
export function compareAuftrag(a: Auftrag, b: Auftrag, field: string, dir: SortDir): number {
  const isSelisihMulai = field === "selisihMulai" || field === "spareRegister";
  const av = isSelisihMulai ? getSelisihMulaiDays(a) : (a as unknown as Record<string, unknown>)[field];
  const bv = isSelisihMulai ? getSelisihMulaiDays(b) : (b as unknown as Record<string, unknown>)[field];

  const aEmpty = isEmpty(av);
  const bEmpty = isEmpty(bv);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;   // a kosong → akhir
  if (bEmpty) return -1;  // b kosong → akhir

  const type = getColumnType(field);
  let cmp = 0;

  if (type === "date") {
    const da = new Date(String(av)).getTime();
    const db = new Date(String(bv)).getTime();
    const daBad = isNaN(da);
    const dbBad = isNaN(db);
    if (daBad && dbBad) cmp = 0;
    else if (daBad) cmp = 1;
    else if (dbBad) cmp = -1;
    else cmp = da - db;
  } else if (type === "number") {
    const na = Number(av);
    const nb = Number(bv);
    const naBad = isNaN(na);
    const nbBad = isNaN(nb);
    if (naBad && nbBad) cmp = 0;
    else if (naBad) cmp = 1;
    else if (nbBad) cmp = -1;
    else cmp = na - nb;
  } else {
    cmp = String(av).localeCompare(String(bv), "id", { sensitivity: "base", numeric: true });
  }

  return dir === "asc" ? cmp : -cmp;
}

/**
 * Default sort per status — diterapkan saat user pindah tab.
 *
 * Mapping dari spec webapp (Auftrag→TO Bali, Ready→Tanggal Mulai,
 * On Process→Send) ke field staff_plan:
 *   - TO Bali       = datenToAsia
 *   - Tanggal Mulai = tanggalMulai
 *   - Send          = datenabgabe (Datenabgabe — tanggal kirim/deadline)
 *   - Selesai       = completedAt (terbaru dulu)
 */
export const DEFAULT_SORT_BY_STATUS: Record<string, SortState> = {
  AUFTRAG:          { field: "datenToAsia",   dir: "asc" },
  PROJECT_INFO:     { field: "datenToAsia",   dir: "asc" },
  READY:            { field: "tanggalMulai",  dir: "asc" },
  ON_PROCESS:       { field: "datenFromAsia", dir: "asc" }, // = webapp "send"
  NILAI_STAFF:      { field: "datenToAsia",   dir: "asc" },
  SELESAI:          { field: "completedAt",   dir: "desc" },
};

export const DEFAULT_SORT_FALLBACK: SortState = { field: "datenToAsia", dir: "asc" };

export function getDefaultSort(status: string): SortState {
  return DEFAULT_SORT_BY_STATUS[status] ?? DEFAULT_SORT_FALLBACK;
}

/**
 * Whitelist kolom yang BOLEH di-sort per status (port webapp
 * SORTABLE_KEYS_BY_STATUS). Status tak ada di map → semua kolom sortable.
 * Mapping webapp→staff_plan: toBali→datenToAsia, startDate→tanggalMulai,
 * send→datenFromAsia.
 */
export const SORTABLE_KEYS_BY_STATUS: Record<string, readonly string[]> = {
  AUFTRAG:    ["datenToAsia"],
  READY:      ["tanggalMulai"],
  ON_PROCESS: ["datenFromAsia"],
};

/** True kalau kolom `field` boleh di-sort untuk `status`. */
export function isSortable(status: string, field: string): boolean {
  const whitelist = SORTABLE_KEYS_BY_STATUS[status];
  if (!whitelist) return true; // status tidak di-restrict → semua sortable
  return whitelist.includes(field);
}

/** localStorage key per status — sort tidak nyangkut antar tab. */
export function sortStorageKey(status: string): string {
  return `auftrag_sort_${status}`;
}
