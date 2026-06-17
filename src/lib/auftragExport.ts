/**
 * Excel export untuk Auftraege — multi-sheet (satu sheet per status), REPLIKA
 * template HMQ webapp (excelExport.ts):
 *   - Header DUA BARIS merged: super-header (row 1) + sub-header (row 2)
 *   - Header text identik dengan tabel + webapp (PROJECT INFO / KOORDINATOR /
 *     ORDER / TO BALI / ... ; sub NO / NAMA PROYEK / FORMAT / ...)
 *   - Fill #00B0F0, font Calibri 11 bold (header) / Arial 9 (data), thin border,
 *     center align untuk kolom kategori/tanggal/angka
 *   - rowColor project → solid fill di seluruh sel data row
 *   - Lebar kolom sesuai template webapp
 *
 * Header di-DERIVE dari config kolom (columnsForStatus) — sumber yang sama
 * dengan tabel — jadi export, tabel, dan webapp dijamin konsisten.
 */

import ExcelJS from "exceljs";
import { format as fmtDate } from "date-fns";
import { compareAuftrag, getDefaultSort, getSpareRegisterDays, type SortState } from "./auftragSort";
import { columnsForStatus, type Col } from "./auftragColumns";
import type { Auftrag } from "@/types";

// Urutan + label sheet per status (sama dengan webapp SHEETS).
const SHEETS: { status: string; name: string }[] = [
  { status: "AUFTRAG",      name: "Auftrag" },
  { status: "PROJECT_INFO", name: "Project Info" },
  { status: "READY",        name: "Ready" },
  { status: "ON_PROCESS",   name: "On Process" },
  { status: "NILAI_STAFF",  name: "Nilai Staff" },
  { status: "SELESAI",      name: "Selesai" },
];

// ── Styling constants (persis webapp excelExport.ts) ────────────────────────────
const HEADER_FILL_ARGB = "FF00B0F0";
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin" }, bottom: { style: "thin" },
  left: { style: "thin" }, right: { style: "thin" },
};
const HEADER_FONT: Partial<ExcelJS.Font> = { name: "Calibri", size: 11, bold: true };
const CENTER_ALIGN: Partial<ExcelJS.Alignment> = { horizontal: "center", vertical: "middle", wrapText: true };
const DATA_FONT: Partial<ExcelJS.Font> = { name: "Arial", size: 9 };
// Kolom data yang di-center (FORMAT..COLLUM) — by index 0-based di config kolom.
// Disamakan dengan webapp CENTER_DATA_COLS (D-L). Kita center kolom dengan
// type date/number/boolean + format/bereichsleitung/lod.
const CENTER_TYPES = new Set(["date", "number", "boolean"]);

// Lebar kolom (Excel char units) — copy persis dari webapp, by column letter.
const W_AUFTRAG: Record<string, number> = {
  A: 10.29, B: 41.43, C: 22.0, D: 16.0, E: 25.86, F: 10.0, G: 7.14, H: 13.43,
  I: 8.43, J: 20.86, K: 10.86, L: 12.57, M: 19.57, N: 16.0, O: 12.29, P: 19.14,
  Q: 24.0, R: 17.86, S: 22.0,
};
const W_PROJECT_INFO: Record<string, number> = {
  A: 8.0, B: 25.29, C: 20.0, D: 23.29, E: 17.29, F: 8.43, G: 8.43, H: 10.71,
  I: 8.43, J: 14.0, K: 8.43, L: 8.43, M: 8.43, N: 8.43, O: 8.43, P: 13.43,
  Q: 8.43, R: 24.57, S: 14.0, T: 43.14, U: 8.43, V: 8.43, W: 22.43, X: 8.86,
  Y: 14.57, Z: 13.0,
};

function colLetter(idx1: number): string {
  let s = "", n = idx1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function toArgb(hex: string | null): string | undefined {
  if (!hex) return undefined;
  const h = hex.replace("#", "").trim();
  if (h.length === 6) return "FF" + h.toUpperCase();
  if (h.length === 8) return h.toUpperCase();
  return undefined;
}

/** Koordinator placeholder dari PDF (XXX / NN / N.N. / - / ?) → diperlakukan
 *  kosong, konsisten dengan tabel. */
function isPlaceholderName(v: unknown): boolean {
  const t = String(v ?? "").trim().toUpperCase().replace(/\./g, "");
  return t === "" || t === "-" || t === "?" || t === "NN" || t === "TBD" || /^X+$/.test(t);
}

function cellValue(a: Auftrag, col: Col): string | number {
  if (col.key === "spareRegister") {
    const days = getSpareRegisterDays(a);
    return days === null ? "" : days;
  }
  const v = a[col.key];
  if (v === null || v === undefined || v === "") return "";
  // Kolom koordinator: sembunyikan nilai placeholder.
  if (col.key === "coordinator" && isPlaceholderName(v)) return "";
  if (col.type === "number") return Number(v) || 0;
  if (col.type === "boolean") return v ? "✓" : "";
  if (col.type === "date") {
    try {
      const d = new Date(String(v));
      if (!isNaN(d.getTime())) return fmtDate(d, "dd.MM.yyyy");
    } catch { /* ignore */ }
    return "";
  }
  return String(v);
}

/**
 * Bangun layout header 2-baris dari config kolom. Run kolom yang share `group`:
 *   - span > 1            → merge row1 melintang group, row2 isi label per kolom
 *   - span === 1, no label→ merge vertikal (row1:row2), value = nama group
 *   - span === 1, ada label→ row1 = group, row2 = label
 * Identik dengan buildGroups tabel + webapp AUFTRAG/PI headers.
 */
function buildHeaderLayout(cols: Col[]): {
  merges: string[];
  cells: { addr: string; value: string }[];
} {
  const merges: string[] = [];
  const cells: { addr: string; value: string }[] = [];

  let i = 0;
  while (i < cols.length) {
    const group = cols[i].group || cols[i].label || String(cols[i].key);
    let span = 1;
    while (i + span < cols.length && (cols[i + span].group || "") === (cols[i].group || "") && cols[i].group) {
      span++;
    }
    const startLetter = colLetter(i + 1);

    if (span > 1) {
      // Multi-col group: super-header merged di row 1, sub-label per kolom row 2.
      const endLetter = colLetter(i + span);
      merges.push(`${startLetter}1:${endLetter}1`);
      cells.push({ addr: `${startLetter}1`, value: group });
      for (let j = 0; j < span; j++) {
        const c = cols[i + j];
        cells.push({ addr: `${colLetter(i + j + 1)}2`, value: c.label || c.group || String(c.key) });
      }
    } else {
      const c = cols[i];
      if (!c.label) {
        // Single-col tanpa sub-label → merge vertikal, value = group.
        merges.push(`${startLetter}1:${startLetter}2`);
        cells.push({ addr: `${startLetter}1`, value: group });
      } else {
        cells.push({ addr: `${startLetter}1`, value: group });
        cells.push({ addr: `${startLetter}2`, value: c.label });
      }
    }
    i += span;
  }
  return { merges, cells };
}

export type SortOverrides = Record<string, SortState>;

export async function buildAuftragWorkbook(
  auftraege: Auftrag[],
  sortOverrides: SortOverrides = {},
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "staff_plan — Auftraege";
  wb.created = new Date();

  for (const sheet of SHEETS) {
    const ws = wb.addWorksheet(sheet.name);
    const cols = columnsForStatus(sheet.status);
    const totalCols = cols.length;
    const widthMap = sheet.status === "AUFTRAG" ? W_AUFTRAG : W_PROJECT_INFO;

    // 1) Lebar kolom (by letter, copy webapp; fallback 10).
    for (let c = 1; c <= totalCols; c++) {
      ws.getColumn(c).width = widthMap[colLetter(c)] ?? 10;
    }

    // 2) Style semua sel header row 1-2 (termasuk yang akan di-merge).
    for (let r = 1; r <= 2; r++) {
      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(r, c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL_ARGB } };
        cell.font = HEADER_FONT;
        cell.alignment = CENTER_ALIGN;
        cell.border = THIN_BORDER;
      }
    }

    // 3) Tulis nilai header + 4) merge.
    const { merges, cells } = buildHeaderLayout(cols);
    for (const h of cells) ws.getCell(h.addr).value = h.value;
    for (const m of merges) ws.mergeCells(m);

    // 5) Data rows — filter status, sort (override / default).
    const rows = auftraege.filter((a) => a.status === sheet.status);
    const sort = sortOverrides[sheet.status] ?? getDefaultSort(sheet.status);
    rows.sort((a, b) => compareAuftrag(a, b, sort.field, sort.dir));

    let r = 3;
    for (const a of rows) {
      const fill = toArgb(a.rowColor);
      for (let ci = 0; ci < totalCols; ci++) {
        const col = cols[ci];
        const cell = ws.getCell(`${colLetter(ci + 1)}${r}`);
        cell.value = cellValue(a, col) as ExcelJS.CellValue;
        cell.font = DATA_FONT;
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: "middle",
          wrapText: false,
          ...(CENTER_TYPES.has(col.type ?? "text") ? { horizontal: "center" } : {}),
        };
        if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      }
      r++;
    }

    // Freeze 2 baris header.
    ws.views = [{ state: "frozen", ySplit: 2 }];
  }

  const buf = (await wb.xlsx.writeBuffer()) as unknown as Buffer;
  return buf;
}
