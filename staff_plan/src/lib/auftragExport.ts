/**
 * Excel export untuk Auftraege — multi-sheet (satu sheet per status), styled
 * header, row colors. Port konsep dari webapp excelExport.ts, diadaptasi ke
 * field staff_plan.
 *
 * Tidak meniru template HMQ info.xlsx persis (staff_plan tidak punya template
 * itu) — pakai layout kolom yang masuk akal untuk data Auftrag.
 */

import ExcelJS from "exceljs";
import { format as fmtDate } from "date-fns";
import { compareAuftrag, getDefaultSort, type SortState } from "./auftragSort";
import type { Auftrag } from "@/types";

// Urutan + label sheet per status.
const SHEETS: { status: string; name: string }[] = [
  { status: "AUFTRAG",          name: "Auftrag" },
  { status: "PROJECT_INFO",     name: "Project Info" },
  { status: "READY",            name: "Project Ready" },
  { status: "ON_PROCESS",       name: "On Process" },
  { status: "NILAI_STAFF",      name: "Nilai Staff" },
  { status: "SELESAI",          name: "Selesai" },
];

// Kolom yang di-export per sheet. key = field Auftrag, type untuk formatting.
const COLUMNS: { key: keyof Auftrag; label: string; width: number; type?: "date" | "number" }[] = [
  { key: "auftragNr",        label: "Auftrag No",   width: 16 },
  { key: "projektId",        label: "Projekt ID",   width: 14 },
  { key: "projektname",      label: "Project Name", width: 28 },
  { key: "projektort",       label: "Ort",          width: 18 },
  { key: "bereichsleitung",  label: "Bereichs",     width: 14 },
  { key: "coordinator",      label: "Koordinator",  width: 14 },
  { key: "format",           label: "Format",       width: 14 },
  { key: "lod",              label: "LOD",          width: 8 },
  { key: "hoursTotal",       label: "Hours",        width: 8,  type: "number" },
  { key: "timeNeeded",       label: "Time Needed",  width: 12, type: "number" },
  { key: "kelebihan",        label: "Kelebihan",    width: 10, type: "number" },
  { key: "datenToAsia",      label: "To Bali",      width: 12, type: "date" },
  { key: "datenFromAsia",    label: "From Bali",    width: 12, type: "date" },
  { key: "datenabgabe",      label: "To Customer",  width: 12, type: "date" },
  { key: "tanggalMulai",     label: "Tanggal Mulai",width: 12, type: "date" },
  { key: "completedAt",      label: "Selesai",      width: 12, type: "date" },
  { key: "highlightInfo",    label: "Highlight",    width: 24 },
  { key: "bemerkungen",      label: "Bemerkungen",  width: 24 },
];

const HEADER_FILL = "FF00B0F0";   // biru muda — konsisten dengan webapp template
const HEADER_FONT = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };

/** Normalisasi hex "#RRGGBB" → "FFRRGGBB" untuk ExcelJS ARGB. null → undefined. */
function toArgb(hex: string | null): string | undefined {
  if (!hex) return undefined;
  const h = hex.replace("#", "").trim();
  if (h.length === 6) return "FF" + h.toUpperCase();
  if (h.length === 8) return h.toUpperCase();
  return undefined;
}

function cellValue(a: Auftrag, key: keyof Auftrag, type?: "date" | "number"): string | number {
  const v = a[key];
  if (v === null || v === undefined || v === "") return "";
  if (type === "number") return Number(v) || 0;
  if (type === "date") {
    try {
      const d = new Date(String(v));
      if (!isNaN(d.getTime())) return fmtDate(d, "dd.MM.yyyy");
    } catch { /* ignore */ }
    return "";
  }
  return String(v);
}

export type SortOverrides = Record<string, SortState>;

/**
 * Build workbook buffer. sortOverrides opsional — per status pakai sort yang
 * dikirim client (sync dengan UI). Status tanpa override pakai default.
 */
export async function buildAuftragWorkbook(
  auftraege: Auftrag[],
  sortOverrides: SortOverrides = {},
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "staff_plan — Auftraege";
  wb.created = new Date();

  for (const sheet of SHEETS) {
    const ws = wb.addWorksheet(sheet.name);

    // Header row
    ws.columns = COLUMNS.map((c) => ({ header: c.label, key: String(c.key), width: c.width }));
    const headerRow = ws.getRow(1);
    headerRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
      cell.font = HEADER_FONT;
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.border = {
        top: { style: "thin" }, bottom: { style: "thin" },
        left: { style: "thin" }, right: { style: "thin" },
      };
    });
    headerRow.height = 20;

    // Data rows — filter by status, sort by override / default.
    const rows = auftraege.filter((a) => a.status === sheet.status);
    const sort = sortOverrides[sheet.status] ?? getDefaultSort(sheet.status);
    rows.sort((a, b) => compareAuftrag(a, b, sort.field, sort.dir));

    for (const a of rows) {
      const rowData: Record<string, string | number> = {};
      for (const c of COLUMNS) rowData[String(c.key)] = cellValue(a, c.key, c.type);
      const row = ws.addRow(rowData);
      const fill = toArgb(a.rowColor);
      row.eachCell((cell) => {
        cell.font = { size: 10 };
        cell.border = {
          top: { style: "thin" }, bottom: { style: "thin" },
          left: { style: "thin" }, right: { style: "thin" },
        };
        if (fill) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        }
      });
    }

    // Freeze header row.
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }

  const buf = (await wb.xlsx.writeBuffer()) as unknown as Buffer;
  return buf;
}
