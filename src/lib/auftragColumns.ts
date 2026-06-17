/**
 * Column config tabel Auftraege — replika persis layout webapp ProjectTable
 * (AUFTRAG_COLUMNS / PROJECT_INFO_COLUMNS / SELESAI_COLUMNS), diadaptasi ke
 * field staff_plan (nama Jerman).
 *
 * Mapping webapp → staff_plan:
 *   projectNo→auftragNr, name→projektname, koordinator→coordinator,
 *   formatHmqAsia→format, toBali→datenToAsia, send→datenFromAsia,
 *   toCustomer→datenabgabe, hours→hoursTotal, columnValue→collum,
 *   startDate→tanggalMulai, atap→specialistAtap, jendelaPintu→specialistFenster,
 *   umgebung→specialistUmgebung, tangga→specialistTangga, stahl→specialistStahl,
 *   pipa→specialistPipa, lantai→specialistLantai, keterangan→ket,
 *   overtime→overtimeNote, overdate→overdateNote.
 */

import type { Auftrag } from "@/types";

export type ColType = "text" | "number" | "date" | "boolean";

export type AuftragColumnKey = keyof Auftrag | "spareRegister";

export type Col = {
  key: AuftragColumnKey;
  /** Sub-header label. Kosong = pakai nama group sebagai single-col header. */
  label: string;
  /** Super-header group. Single-col group → label di tengah (rowSpan2). */
  group: string;
  width: number;
  type?: ColType;
};

// ── AUFTRAG (status awal) — 19 kolom, urutan persis webapp ──────────────────────
export const AUFTRAG_COLUMNS: Col[] = [
  { key: "auftragNr",         label: "NO",              group: "PROJECT INFO",  width: 144 },
  { key: "projektname",       label: "NAMA PROYEK",     group: "PROJECT INFO",  width: 192 },
  { key: "coordinator",       label: "",                group: "KOORDINATOR",   width: 170 },
  { key: "format",            label: "FORMAT",          group: "ORDER",         width: 130 },
  { key: "bereichsleitung",   label: "BEREICHSLEITUNG", group: "ORDER",         width: 160 },
  { key: "video",             label: "VIDEO",           group: "ORDER",         width: 70,  type: "boolean" },
  { key: "lod",               label: "LOD",             group: "ORDER",         width: 70  },
  { key: "datenToAsia",       label: "",                group: "TO BALI",       width: 100,  type: "date" },
  { key: "datenFromAsia",     label: "",                group: "SEND",          width: 100,  type: "date" },
  { key: "datenabgabe",       label: "",                group: "TO CUSTOMER",   width: 100, type: "date" },
  { key: "hoursTotal",        label: "",                group: "HOURS",         width: 75,  type: "number" },
  { key: "collum",            label: "",                group: "COLLUM",        width: 75,  type: "number" },
  { key: "timeNeeded",        label: "",                group: "TIME NEEDED",   width: 100, type: "number" },
  { key: "kelebihan",         label: "",                group: "KELEBIHAN",     width: 100, type: "number" },
  { key: "titelblat",         label: "",                group: "Titelblat",     width: 95  },
  { key: "tanggalMulai",      label: "",                group: "Tanggal Mulai", width: 100, type: "date" },
  { key: "spareRegister",     label: "",                group: "SPARE REGISTER",width: 120, type: "number" },
  { key: "postScript",        label: "",                group: "Post Script",   width: 110 },
  { key: "coordinatorManual", label: "",                group: "Koordinat Ex",  width: 120 },
  { key: "highlightInfo",     label: "",                group: "HIGHLIGHT INFO",width: 130 },
];

// ── PROJECT_INFO / READY / ON_PROCESS / NILAI_STAFF — tambah specialist + dst ── 
export const PROJECT_INFO_COLUMNS: Col[] = [
  { key: "auftragNr",       label: "NO",              group: "PROJECT INFO",  width: 144 },
  { key: "projektname",     label: "NAMA PROYEK",     group: "PROJECT INFO",  width: 192 },
  { key: "coordinator",     label: "",                group: "KOORDINATOR",   width: 170 },
  { key: "format",          label: "FORMAT",          group: "ORDER",         width: 130 },
  { key: "bereichsleitung", label: "BEREICHSLEITUNG", group: "ORDER",         width: 160 }, 
  { key: "video",           label: "VIDEO",           group: "ORDER",         width: 70,  type: "boolean" },
  { key: "lod",             label: "LOD",             group: "ORDER",         width: 70  },
  { key: "datenToAsia",     label: "",                group: "TO BALI",       width: 100,  type: "date" },
  { key: "datenFromAsia",   label: "",                group: "SEND",          width: 100,  type: "date" },
  { key: "datenabgabe",     label: "",                group: "TO CUSTOMER",   width: 100, type: "date" },
  { key: "hoursTotal",      label: "",                group: "HOURS",         width: 75,  type: "number" },
  { key: "collum",          label: "",                group: "COLLUM",        width: 75,  type: "number" },
  { key: "overtimeNote",    label: "",                group: "overtime",      width: 60 },
  { key: "overdateNote",    label: "",                group: "OVERDATE",      width: 100, type: "date" },
  { key: "titelblat",       label: "",                group: "Titelblat",     width: 95  },
  { key: "tanggalMulai",    label: "",                group: "Tanggal Mulai", width: 100, type: "date" },
  { key: "spareRegister",   label: "",                group: "SPARE REGISTER",width: 120, type: "number" },
  { key: "hotlink",         label: "",                group: "Hotlink",       width: 90  },
  { key: "specialistAtap",     label: "Atap",         group: "Specialist",    width: 90  },
  { key: "specialistFenster",  label: "Jendela/Pintu",group: "Specialist",    width: 110 },
  { key: "specialistUmgebung", label: "Umgebung",     group: "Specialist",    width: 110 },
  { key: "specialistTangga",   label: "Tangga",       group: "Specialist",    width: 90  },
  { key: "specialistStahl",    label: "Stahl",        group: "Specialist",    width: 90  },
  { key: "specialistPipa",     label: "Pipa",         group: "Specialist",    width: 80  },
  { key: "specialistLantai",   label: "Lantai",       group: "Specialist",    width: 90  },
  { key: "bemerkungen",        label: "",             group: "KETERANGAN",    width: 220 },
];

// ── SELESAI — sama dengan PROJECT_INFO + completedAt ────────────────────────────
export const SELESAI_COLUMNS: Col[] = [
  ...PROJECT_INFO_COLUMNS,
  { key: "completedAt", label: "", group: "TANGGAL SELESAI", width: 110, type: "date" },
];

/** Pilih column set sesuai status tab. */
export function columnsForStatus(status: string): Col[] {
  if (status === "AUFTRAG") return AUFTRAG_COLUMNS;
  if (status === "SELESAI") return SELESAI_COLUMNS;
  return PROJECT_INFO_COLUMNS; // PROJECT_INFO, READY, ON_PROCESS, NILAI_STAFF
}

/** Kolom sticky-left (frozen) — sama seperti webapp: NO + NAMA PROYEK. */
export const STICKY_KEYS: ReadonlySet<string> = new Set(["auftragNr", "projektname"]);
