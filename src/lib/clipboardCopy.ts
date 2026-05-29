/**
 * Copy ke clipboard dengan format siap-paste ke Excel — port dari webapp
 * (web/src/lib/clipboardCopy.ts), diadaptasi ke field Auftrag staff_plan
 * (nama Jerman + tanggal DateTime + hoursTotal Int).
 *
 * Output 2 MIME sekaligus:
 *   - text/plain : TSV (fallback paste teks)
 *   - text/html  : <table> dengan inline background-color (warna baris ikut
 *                  ke Excel sebagai cell fill) + number-format per kolom.
 *
 * User cukup Ctrl+V di Excel — kolom otomatis terisi sesuai template, warna
 * baris jadi background sel.
 */

// ── Transformasi format ─────────────────────────────────────────────────────────

/**
 * Transformasi auftragNr: "61_3265" → "61'3265.0000", "61_3265_1" → "61'3265.0001".
 * Tanpa underscore → biarkan apa adanya (toleran ke format nomor lain).
 */
export function transformProjectNo(no: string): string {
  if (!no || no === "-") return "";
  const parts = no.split("_");
  if (parts.length < 2) return no;
  const main = `${parts[0]}'${parts[1]}`;
  const suffix = (parts[2] || "0").padStart(4, "0");
  return `${main}.${suffix}`;
}

/**
 * Format tanggal staff_plan (Date | ISO string | null) → "DD.MM.YY" (2-digit
 * year), konsisten dengan template Excel user. Invalid/null → "".
 */
export function transformDate(d: string | Date | null | undefined): string {
  if (!d) return "";
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return "";
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yy = String(dt.getFullYear()).slice(-2);
  return `${dd}.${mm}.${yy}`;
}

/** Koordinator: pisahkan `,` → `/`. "Esa, Rion" → "Esa/Rion". */
export function transformCoordinator(coord: string): string {
  if (!coord || coord === "-") return "";
  return coord.split(",").map((s) => s.trim()).filter(Boolean).join("/");
}

// ── Payload ─────────────────────────────────────────────────────────────────────

export type CopyRow = {
  auftragNr: string;
  projektname: string;
  datenToAsia: string | Date | null;   // → "to Bali"
  datenFromAsia: string | Date | null;  // → "to Swiss" / send
  hoursTotal: number;                   // → "Time"
  coordinator: string;
  rowColor: string | null;
};

/**
 * Layout target Excel template:
 *   - "auftrag" → Auftrag / Project Info / Ready / Nilai Staff / Selesai (9 sel).
 *   - "default" → HANYA On Process (10 sel, ada kolom Priority kosong di I).
 * Disamakan dengan webapp (web/src/lib/clipboardCopy.ts getSheetLayout).
 */
export type SheetLayout = "auftrag" | "default";

export function getSheetLayout(currentStatus: string): SheetLayout {
  return currentStatus === "ON_PROCESS" ? "default" : "auftrag";
}

/**
 * 1 row → array string siap tab-join.
 *   auftrag (9): | Nr | _ | Projekt | _ | _ | to Bali | to Swiss | Time | Coordinator |
 *   default (10): + kolom Priority kosong sebelum Coordinator.
 */
function transformRow(r: CopyRow, layout: SheetLayout): string[] {
  const empty = "";
  const no = transformProjectNo(r.auftragNr);
  const name = r.projektname === "-" ? "" : r.projektname;
  const toBali = transformDate(r.datenToAsia);
  const send = transformDate(r.datenFromAsia);
  const hours = r.hoursTotal > 0 ? String(r.hoursTotal) : "";
  const koord = transformCoordinator(r.coordinator);

  if (layout === "auftrag") {
    return [no, empty, name, empty, empty, toBali, send, hours, koord];
  }
  return [no, empty, name, empty, empty, toBali, send, hours, empty, koord];
}

export function buildTSV(rows: CopyRow[], layout: SheetLayout): string {
  return rows.map((r) => transformRow(r, layout).join("\t")).join("\n");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Build <table> HTML dengan inline background-color + number-format per kolom.
 * Pola border per-kolom & mso-number-format identik webapp (template coba.xlsx):
 *   - NO (A), to Bali (F), to Swiss (G) → force text ('@') supaya apostrophe /
 *     tanggal tidak di-reinterpret Excel.
 *   - Time (H) → format # "hr".
 *   - F/G/H di-center.
 */
export function buildHTML(rows: CopyRow[], layout: SheetLayout): string {
  const BORDER = "0.5pt solid #000000";
  function borderStyle(colIdx: number): string {
    let left = BORDER;
    let right = BORDER;
    if (colIdx === 0) right = "none";
    else if (colIdx === 1) left = "none";
    else if (colIdx === 2) right = "none";
    else if (colIdx === 3 || colIdx === 4) { left = "none"; right = "none"; }
    return `;border-top:${BORDER};border-bottom:${BORDER};border-left:${left};border-right:${right}`;
  }

  const trs = rows
    .map((r) => {
      const cells = transformRow(r, layout);
      const bg = r.rowColor ?? "";
      const styleParts = ["font-family:Arial", "font-size:9pt", "color:#000000", "white-space:nowrap"];
      if (bg) styleParts.push(`background-color:${bg}`);
      const baseStyle = styleParts.join(";");

      const tds = cells
        .map((c, i) => {
          const borders = borderStyle(i);
          let extra = "";
          if (i === 0 || i === 5 || i === 6) extra = `;mso-number-format:'\\@'`;
          else if (i === 7) extra = `;mso-number-format:'\\#\\ \\0022hr\\0022'`;
          if (i === 5 || i === 6 || i === 7) extra += `;text-align:center`;
          return `<td style="${baseStyle}${borders}${extra}">${escapeHtml(c)}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");

  return `<table style="border-collapse:collapse">${trs}</table>`;
}

/**
 * Salin daftar row ke clipboard (text/plain + text/html). Return true kalau sukses.
 * `currentStatus` menentukan layout (lihat getSheetLayout).
 */
export async function copyRowsForExcel(
  rows: CopyRow[],
  currentStatus: string
): Promise<boolean> {
  if (rows.length === 0) return false;
  const layout = getSheetLayout(currentStatus);
  const tsv = buildTSV(rows, layout);
  const html = buildHTML(rows, layout);
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([tsv], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return true;
    }
    await navigator.clipboard.writeText(tsv);
    return true;
  } catch {
    return false;
  }
}
