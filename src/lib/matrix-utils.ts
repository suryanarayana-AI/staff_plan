import type { Employee, EmployeeSkillRating } from "@/types";

// ─── Types ───────────────────────────────────────────────
export type CellKey = `${string}:${string}`;
export type ViewMode = "heatmap" | "radar" | "list";

export type ColDef = { skillName: string; subLabel: string; schwierigkeit: string };
export type GroupDef = { group: string; tag: string; headerBg: string; subBg: string; cols: ColDef[] };
export type FlatCol = ColDef & { headerBg: string; subBg: string; group: string };

export type CellValue = { rating: number; label: string; display: string };
export type DirtyEntry = { rating: number; ratingLabel: string };

export type SortConfig = { skillName: string; direction: "asc" | "desc" } | null;

export type MatrixStats = {
  teamAvg: number;
  gapCount: number;
  expertCount: number;
  coverage: number;
};

// ─── Color ramp (sequential blue — accessible) ──────────
export const RATING_COLORS: Record<number, { bg: string; text: string; cls: string }> = {
  0: { bg: "transparent", text: "#9CA3AF", cls: "text-gray-400" },
  1: { bg: "#DBEAFE", text: "#1E40AF", cls: "bg-blue-100 text-blue-800" },
  2: { bg: "#BFDBFE", text: "#1E3A8A", cls: "bg-blue-200 text-blue-900" },
  3: { bg: "#93C5FD", text: "#1E3A8A", cls: "bg-blue-300 text-blue-900" },
  4: { bg: "#60A5FA", text: "#FFFFFF", cls: "bg-blue-400 text-white" },
  5: { bg: "#3B82F6", text: "#FFFFFF", cls: "bg-blue-500 text-white" },
  6: { bg: "#2563EB", text: "#FFFFFF", cls: "bg-blue-600 text-white" },
};

export const LABEL_COLORS: Record<string, { bg: string; text: string; cls: string }> = {
  M: { bg: "#7C3AED", text: "#FFFFFF", cls: "bg-violet-600 text-white" },
  W: { bg: "#DB2777", text: "#FFFFFF", cls: "bg-pink-600 text-white" },
  x: { bg: "#6B7280", text: "#FFFFFF", cls: "bg-gray-500 text-white" },
};

// ─── Column structure (from Excel) ───────────────────────
export const COLUMN_STRUCTURE: GroupDef[] = [
  { group: "IT", tag: "IT", headerBg: "#C0C0C0", subBg: "#D9D9D9", cols: [
    { skillName: "IT", subLabel: "IT", schwierigkeit: "" },
  ]},
  { group: "Register", tag: "IT", headerBg: "#ADADAD", subBg: "#D0CFCF", cols: [
    { skillName: "Register", subLabel: "Trimble Work", schwierigkeit: "" },
    { skillName: "STATIC X7", subLabel: "STATIC X7", schwierigkeit: "" },
    { skillName: "Timms", subLabel: "Timms", schwierigkeit: "" },
    { skillName: "Einstellungen Projekt-Info", subLabel: "Einstellungen Projekt-Info", schwierigkeit: "" },
  ]},
  { group: "Preparing", tag: "C", headerBg: "#F4B183", subBg: "#F8CBAD", cols: [
    { skillName: "Preparing", subLabel: "Story Setting", schwierigkeit: "****" },
    { skillName: "Middelling", subLabel: "Middelling / Delta Analyse", schwierigkeit: "" },
    { skillName: "Training / Meeting", subLabel: "Training / Meeting", schwierigkeit: "" },
    { skillName: "AV Daten", subLabel: "AV Daten", schwierigkeit: "" },
  ]},
  { group: "Decken", tag: "", headerBg: "#A9D18E", subBg: "#C5E0B4", cols: [
    { skillName: "Decken", subLabel: "Slab / Mesh / Beam / Shell / Composite", schwierigkeit: "*" },
  ]},
  { group: "Wände", tag: "", headerBg: "#F4B183", subBg: "#F8CBAD", cols: [
    { skillName: "Wände", subLabel: "Wall / Wall End / Mesh / Column", schwierigkeit: "*" },
  ]},
  { group: "Dach", tag: "", headerBg: "#C9C9C9", subBg: "#DCDCDC", cols: [
    { skillName: "Dach", subLabel: "Roof / Mesh / Shell / Column / Beam", schwierigkeit: "***" },
  ]},
  { group: "Slanted Obj.", tag: "C", headerBg: "#FFD966", subBg: "#FFE699", cols: [
    { skillName: "Slanted Obj", subLabel: "Wall / Slab / Column / Beam / Mesh", schwierigkeit: "***" },
  ]},
  { group: "Türen", tag: "", headerBg: "#9DC3E6", subBg: "#BDD7EE", cols: [
    { skillName: "Türen", subLabel: "Door / Opening / Library", schwierigkeit: "**" },
  ]},
  { group: "Fenster", tag: "", headerBg: "#8FAADC", subBg: "#BDD0EC", cols: [
    { skillName: "Fenster", subLabel: "Window / Skylight / Opening / Shell", schwierigkeit: "***" },
  ]},
  { group: "Einrichtung", tag: "", headerBg: "#A9D18E", subBg: "#C5E0B4", cols: [
    { skillName: "Einrichtung", subLabel: "Küche / Sanitär / Technik / Möbel", schwierigkeit: "*" },
  ]},
  { group: "Treppe", tag: "", headerBg: "#ADADAD", subBg: "#D0CFCF", cols: [
    { skillName: "Treppe", subLabel: "Stair / Slab / Library", schwierigkeit: "***" },
  ]},
  { group: "Geländer", tag: "", headerBg: "#F4B183", subBg: "#F8CBAD", cols: [
    { skillName: "Geländer", subLabel: "Railing / Library", schwierigkeit: "**" },
  ]},
  { group: "Stahl", tag: "", headerBg: "#FFD966", subBg: "#FFE699", cols: [
    { skillName: "Stahlkonstruktion", subLabel: "Stahlkonstruktion", schwierigkeit: "**" },
  ]},
  { group: "Mastskelett", tag: "", headerBg: "#C9C9C9", subBg: "#DCDCDC", cols: [
    { skillName: "Mastskelett", subLabel: "Mastskelett", schwierigkeit: "" },
  ]},
  { group: "Leitungen", tag: "", headerBg: "#8E97A5", subBg: "#B9BEC8", cols: [
    { skillName: "Leitungen", subLabel: "Pipes", schwierigkeit: "**" },
  ]},
  { group: "Fassade/ Decoration", tag: "", headerBg: "#FFD966", subBg: "#FFE699", cols: [
    { skillName: "Fassade/Decoration", subLabel: "Complex Profiles / Shell / Morph", schwierigkeit: "**" },
  ]},
  { group: "3D Terrain / Umgebung", tag: "", headerBg: "#C9C9C9", subBg: "#DCDCDC", cols: [
    { skillName: "3D Terrain / Umgebung", subLabel: "Mesh / Library", schwierigkeit: "***" },
    { skillName: "Geländemodell", subLabel: "Geländemodell / Gebäudemodell [Z]", schwierigkeit: "" },
  ]},
  { group: "Bemassung", tag: "Z", headerBg: "#F4B183", subBg: "#F8CBAD", cols: [
    { skillName: "Bemassung", subLabel: "Raster", schwierigkeit: "***" },
    { skillName: "Masslinien", subLabel: "Masslinien / Höhenkoten", schwierigkeit: "" },
    { skillName: "Hotlinks", subLabel: "Hotlinks / Module", schwierigkeit: "" },
    { skillName: "Beschriftungen", subLabel: "Beschriftungen / Raumstempel", schwierigkeit: "" },
  ]},
  { group: "Layout / Partner", tag: "Z", headerBg: "#FFD966", subBg: "#FFE699", cols: [
    { skillName: "Layout / Partner", subLabel: "Worksheet / Layouts / Masterlayouts", schwierigkeit: "***" },
  ]},
  { group: "Additional AC Tools", tag: "Z", headerBg: "#9DC3E6", subBg: "#BDD7EE", cols: [
    { skillName: "Additional AC Tools", subLabel: "Issue Manager / Collision-Tool", schwierigkeit: "" },
  ]},
  { group: "Import- & Export-Übersetzer", tag: "C", headerBg: "#A9D18E", subBg: "#C5E0B4", cols: [
    { skillName: "Import- & Export-Übersetzer", subLabel: "2D / Publisher / PDF / DWG / DXF", schwierigkeit: "***" },
    { skillName: "3D Übersetzer", subLabel: "3D - PLA / IFC / BIMx", schwierigkeit: "" },
    { skillName: "PointCab Übersetzer", subLabel: "PointCab, LadyBug", schwierigkeit: "" },
    { skillName: "Autodesk Übersetzer", subLabel: "Autodesk .itp / .cat", schwierigkeit: "" },
  ]},
  { group: "Kontrolle", tag: "", headerBg: "#9DC3E6", subBg: "#BDD7EE", cols: [
    { skillName: "Kontrolle", subLabel: "Finishing Cek List / Exporte", schwierigkeit: "*" },
  ]},
  { group: "Add-On", tag: "C", headerBg: "#C9C9C9", subBg: "#DCDCDC", cols: [
    { skillName: "Add-On", subLabel: "IFC Viewer", schwierigkeit: "****" },
    { skillName: "BIMx", subLabel: "BIMx", schwierigkeit: "" },
    { skillName: "Rhino", subLabel: "Rhino", schwierigkeit: "" },
    { skillName: "PointCab Origin", subLabel: "PointCab Origin [IT]", schwierigkeit: "" },
    { skillName: "PointCab Plugin", subLabel: "PointCab Plugin", schwierigkeit: "" },
  ]},
  { group: "Werbung", tag: "Z", headerBg: "#ADADAD", subBg: "#D0CFCF", cols: [
    { skillName: "Werbung", subLabel: "Fotos / Animation", schwierigkeit: "" },
  ]},
  { group: "Bibliotheken / Attribute", tag: "C", headerBg: "#F4B183", subBg: "#F8CBAD", cols: [
    { skillName: "Bibliotheken / Attribute", subLabel: "Bibliotheken-manager / Attribute", schwierigkeit: "*****" },
    { skillName: "Favoriten", subLabel: "Favoriten", schwierigkeit: "" },
    { skillName: "Migration", subLabel: "Migration Up/Down-grade / Template Mergen", schwierigkeit: "" },
    { skillName: "Layer", subLabel: "Layer / Layer-combinations / IFC Klassifizierungen", schwierigkeit: "" },
  ]},
  { group: "BIM Cloud", tag: "IT", headerBg: "#FFD966", subBg: "#FFE699", cols: [
    { skillName: "BIM Cloud", subLabel: "BIM Cloud / Teamwork", schwierigkeit: "" },
  ]},
  { group: "Trainer", tag: "", headerBg: "#A9D18E", subBg: "#C5E0B4", cols: [
    { skillName: "Trainer", subLabel: "Trainer", schwierigkeit: "" },
  ]},
  { group: "Kontrolle/ Finishing", tag: "", headerBg: "#9DC3E6", subBg: "#BDD7EE", cols: [
    { skillName: "Kontrolle/ Finishing", subLabel: "Kontrolle/ Finishing", schwierigkeit: "" },
  ]},
  { group: "BIMmTOOL", tag: "", headerBg: "#ADADAD", subBg: "#D0CFCF", cols: [
    { skillName: "BIMmTOOL", subLabel: "BIMmTOOL", schwierigkeit: "" },
  ]},
  { group: "2D", tag: "", headerBg: "#9999FF", subBg: "#9999FF", cols: [
    { skillName: "2D", subLabel: "DWG", schwierigkeit: "***" },
  ]},
];

export const TAB_GROUPS = [
  { label: "View All", groups: COLUMN_STRUCTURE },
  { label: "IT & Register", groups: COLUMN_STRUCTURE.filter((g) => ["IT", "Register"].includes(g.group)) },
  { label: "Preparing", groups: COLUMN_STRUCTURE.filter((g) => g.group === "Preparing") },
  { label: "3D Modeling", groups: COLUMN_STRUCTURE.filter((g) => ["Decken", "Wände", "Dach", "Slanted Obj.", "Türen", "Fenster", "Einrichtung", "Treppe", "Geländer", "Stahl", "Mastskelett", "Leitungen", "Fassade/Decoration", "3D Terrain / Umgebung"].includes(g.group)) },
  { label: "Bemassung & Layout", groups: COLUMN_STRUCTURE.filter((g) => ["Bemassung", "Layout / Partner", "Additional AC Tools"].includes(g.group)) },
  { label: "Import / Export", groups: COLUMN_STRUCTURE.filter((g) => g.group === "Import- & Export-Übersetzer") },
  { label: "Add-On & Kontrolle", groups: COLUMN_STRUCTURE.filter((g) => ["Kontrolle", "Add-On", "Werbung", "Trainer", "Kontrolle/ Finishing", "BIMmTOOL"].includes(g.group)) },
  { label: "Bibliotheken & BIM", groups: COLUMN_STRUCTURE.filter((g) => ["Bibliotheken / Attribute", "BIM Cloud"].includes(g.group)) },
  { label: "2D", groups: COLUMN_STRUCTURE.filter((g) => g.group === "2D") },
];

// ─── Stable radar categories (7 axes, always consistent) ─
export const RADAR_CATEGORIES = TAB_GROUPS.slice(1); // exclude "All"

export type RadarCategoryData = { category: string; avgRating: number };

/** Compute avg rating per RADAR_CATEGORY for one employee — always 7 axes */
export function getEmployeeRadarByCategory(
  empId: string,
  skillIdMap: Map<string, string>,
  ratings: Map<CellKey, EmployeeSkillRating>,
  dirty: Map<CellKey, DirtyEntry>,
): RadarCategoryData[] {
  return RADAR_CATEGORIES.map((cat) => {
    let sum = 0, count = 0;
    for (const g of cat.groups) {
      for (const col of g.cols) {
        const val = getCellValue(empId, col.skillName, skillIdMap, ratings, dirty);
        if (val.rating > 0) { sum += Math.min(val.rating, 5); count++; }
      }
    }
    return { category: cat.label, avgRating: count > 0 ? Math.round((sum / count) * 10) / 10 : 0 };
  });
}

// ─── Utility functions ───────────────────────────────────

export function getCellValue(
  empId: string,
  skillName: string,
  skillIdMap: Map<string, string>,
  ratings: Map<CellKey, EmployeeSkillRating>,
  dirty: Map<CellKey, DirtyEntry>,
): CellValue {
  const skillId = skillIdMap.get(skillName);
  if (!skillId) return { rating: 0, label: "", display: "" };
  const key: CellKey = `${empId}:${skillId}`;
  const d = dirty.get(key);
  if (d) return { rating: d.rating, label: d.ratingLabel, display: d.ratingLabel || (d.rating > 0 ? String(d.rating) : "") };
  const e = ratings.get(key);
  if (e) return { rating: e.rating, label: e.ratingLabel, display: e.ratingLabel || (e.rating > 0 ? String(e.rating) : "") };
  return { rating: 0, label: "", display: "" };
}

export function parseInputValue(value: string): { rating: number; ratingLabel: string } | null {
  const u = value.toUpperCase().trim();
  if (u === "M") return { rating: 6, ratingLabel: "M" };
  if (u === "W") return { rating: 6, ratingLabel: "W" };
  if (u === "X") return { rating: 5, ratingLabel: "x" };
  if (u === "") return { rating: 0, ratingLabel: "" };
  const n = parseInt(u, 10);
  if (isNaN(n) || n < 0 || n > 5) return null;
  return { rating: n, ratingLabel: "" };
}

export function cycleRating(current: CellValue): { rating: number; ratingLabel: string } {
  if (current.label === "M" || current.label === "W" || current.label === "x") {
    return { rating: 0, ratingLabel: "" };
  }
  const next = current.rating >= 5 ? 0 : current.rating + 1;
  return { rating: next, ratingLabel: "" };
}

export function computeStats(
  employees: Employee[],
  cols: FlatCol[],
  skillIdMap: Map<string, string>,
  ratings: Map<CellKey, EmployeeSkillRating>,
  dirty: Map<CellKey, DirtyEntry>,
): MatrixStats {
  let totalRated = 0, totalSum = 0, gapCount = 0, expertCount = 0, filledCells = 0;
  const totalCells = employees.length * cols.length;

  for (const emp of employees) {
    for (const col of cols) {
      const val = getCellValue(emp.id, col.skillName, skillIdMap, ratings, dirty);
      if (val.rating > 0) {
        totalRated++;
        totalSum += Math.min(val.rating, 5);
        filledCells++;
        if (val.rating >= 5 || val.label === "M") expertCount++;
      }
      if (val.rating > 0 && val.rating <= 2 && !val.label) gapCount++;
    }
  }

  return {
    teamAvg: totalRated > 0 ? Math.round((totalSum / totalRated) * 10) / 10 : 0,
    gapCount,
    expertCount,
    coverage: totalCells > 0 ? Math.round((filledCells / totalCells) * 100) : 0,
  };
}

export function computeGroupCoverage(
  employees: Employee[],
  group: GroupDef,
  skillIdMap: Map<string, string>,
  ratings: Map<CellKey, EmployeeSkillRating>,
  dirty: Map<CellKey, DirtyEntry>,
): number {
  let filled = 0;
  const total = employees.length * group.cols.length;
  if (total === 0) return 0;
  for (const emp of employees) {
    for (const col of group.cols) {
      const val = getCellValue(emp.id, col.skillName, skillIdMap, ratings, dirty);
      if (val.rating > 0) filled++;
    }
  }
  return Math.round((filled / total) * 100);
}

export function getEmployeeSkillsForRadar(
  empId: string,
  groups: GroupDef[],
  skillIdMap: Map<string, string>,
  ratings: Map<CellKey, EmployeeSkillRating>,
  dirty: Map<CellKey, DirtyEntry>,
): { group: string; avgRating: number }[] {
  return groups.map((g) => {
    let sum = 0, count = 0;
    for (const col of g.cols) {
      const val = getCellValue(empId, col.skillName, skillIdMap, ratings, dirty);
      if (val.rating > 0) { sum += Math.min(val.rating, 5); count++; }
    }
    return { group: g.group, avgRating: count > 0 ? Math.round((sum / count) * 10) / 10 : 0 };
  });
}

/** Per-skill rating for radar — each col becomes one axis */
export function getEmployeeSkillsByCols(
  empId: string,
  cols: FlatCol[],
  skillIdMap: Map<string, string>,
  ratings: Map<CellKey, EmployeeSkillRating>,
  dirty: Map<CellKey, DirtyEntry>,
): { label: string; value: number }[] {
  return cols.map((col) => {
    const val = getCellValue(empId, col.skillName, skillIdMap, ratings, dirty);
    return { label: col.subLabel, value: Math.min(val.rating, 5) };
  });
}

// ─── Radar chart SVG helpers ─────────────────────────────

export function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

export function radarPoints(
  data: number[],
  cx: number, cy: number, maxR: number, maxVal: number,
): string {
  const n = data.length;
  return data.map((v, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const r = (v / maxVal) * maxR;
    const p = polarToCartesian(cx, cy, r, angle);
    return `${p.x},${p.y}`;
  }).join(" ");
}

export function gridPolygon(
  n: number, cx: number, cy: number, r: number,
): string {
  return Array.from({ length: n }, (_, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const p = polarToCartesian(cx, cy, r, angle);
    return `${p.x},${p.y}`;
  }).join(" ");
}
