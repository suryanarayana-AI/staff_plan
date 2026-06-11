import "dotenv/config";
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";

const DEFAULT_XLSX =
  "D:/DATA SRI (BACKUP)/SRI_ARIANTINI/APRIL 2026/Data_admin_new/SPEZIALISTEN - 21.05.26_v2.xlsx";

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const xlsxPath = process.argv.find((arg) => arg.toLowerCase().endsWith(".xlsx")) || DEFAULT_XLSX;

const EXCEL_SKILL_COLUMNS = new Map([
  [5, "IT"],
  [6, "Register"],
  [7, "STATIC X7"],
  [8, "Timms"],
  [9, "Einstellungen Projekt-Info"],
  [10, "Preparing"],
  [11, "Middelling"],
  [12, "Training / Meeting"],
  [13, "AV Daten"],
  [14, "Decken"],
  [15, "Wände"],
  [16, "Dach"],
  [17, "Slanted Obj"],
  [18, "Türen"],
  [19, "Fenster"],
  [20, "Einrichtung"],
  [21, "Treppe"],
  [22, "Geländer"],
  [23, "Stahlkonstruktion"],
  [25, "Leitungen"],
  [26, "Fassade/Decoration"],
  [27, "3D Terrain / Umgebung"],
  [28, "Geländemodell"],
  [29, "Bemassung"],
  [30, "Masslinien"],
  [31, "Hotlinks"],
  [32, "Beschriftungen"],
  [33, "Layout / Partner"],
  [34, "Additional AC Tools"],
  [35, "Import- & Export-Übersetzer"],
  [36, "3D Übersetzer"],
  [37, "PointCab Übersetzer"],
  [38, "Autodesk Übersetzer"],
  [39, "Kontrolle"],
  [40, "Add-On"],
  [41, "BIMx"],
  [42, "Rhino"],
  [43, "PointCab Origin"],
  [44, "PointCab Plugin"],
  [45, "Werbung"],
  [46, "Bibliotheken / Attribute"],
  [47, "Favoriten"],
  [48, "Migration"],
  [49, "Layer"],
  [50, "BIM Cloud"],
  [54, "2D"],
]);

const SKIPPED_EXCEL_COLUMNS = new Map([
  [24, "Mastskelett"],
  [51, "Trainer"],
  [52, "Kontrolle/ Finishing"],
  [53, "BIMmTOOL"],
]);

const MANUAL_NAME_MAP = new Map([
  ["eko", "Tri Eko"],
]);

const prisma = new PrismaClient();

function text(cell) {
  const value = cell?.value;
  if (value == null) return "";
  if (typeof value === "object") {
    if (value.richText) return value.richText.map((part) => part.text).join("");
    if (value.text) return value.text;
    if (value.result != null) return String(value.result);
  }
  return String(value);
}

function normalizeName(value) {
  return value.toLowerCase().replace(/\s+/g, "").trim();
}

function parseRating(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  const upper = raw.toUpperCase();
  if (upper === "M") return { rating: 6, ratingLabel: "M" };
  if (upper === "W") return { rating: 6, ratingLabel: "W" };
  if (upper === "X") return { rating: 5, ratingLabel: "x" };

  const rating = Number.parseInt(raw, 10);
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) return null;
  return { rating, ratingLabel: "" };
}

async function main() {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(xlsxPath);
  const sheet = workbook.getWorksheet("Specialist List") || workbook.worksheets[0];
  if (!sheet) throw new Error("Workbook does not contain any worksheet.");

  const employees = await prisma.employee.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, name: true },
  });
  const employeeByName = new Map(employees.map((emp) => [normalizeName(emp.name), emp]));
  const employeeByDisplayName = new Map(employees.map((emp) => [emp.name, emp]));

  const skills = await prisma.skill.findMany({ select: { id: true, name: true } });
  const skillByName = new Map(skills.map((skill) => [skill.name, skill]));

  const missingSkills = [...new Set([...EXCEL_SKILL_COLUMNS.values()].filter((name) => !skillByName.has(name)))];
  if (missingSkills.length > 0) {
    throw new Error(`Missing skills in database: ${missingSkills.join(", ")}`);
  }

  const items = [];
  const unmatchedEmployees = [];
  const invalidValues = [];
  const matchedEmployees = new Set();

  for (let rowNumber = 15; rowNumber <= sheet.rowCount; rowNumber++) {
    const rowNo = text(sheet.getCell(rowNumber, 1)).trim();
    const rawName = text(sheet.getCell(rowNumber, 2)).replace(/\s+/g, " ").trim();
    if (!/^\d+$/.test(rowNo) || !rawName) continue;

    const mappedName = MANUAL_NAME_MAP.get(rawName.toLowerCase()) || rawName;
    const employee = employeeByName.get(normalizeName(mappedName)) || employeeByDisplayName.get(mappedName);
    if (!employee) {
      unmatchedEmployees.push({ row: rowNumber, name: rawName });
      continue;
    }

    matchedEmployees.add(employee.name);

    for (const [columnNumber, skillName] of EXCEL_SKILL_COLUMNS) {
      const parsed = parseRating(text(sheet.getCell(rowNumber, columnNumber)));
      if (!parsed) continue;

      const skill = skillByName.get(skillName);
      items.push({
        employeeId: employee.id,
        skillId: skill.id,
        rating: parsed.rating,
        ratingLabel: parsed.ratingLabel,
        employeeName: employee.name,
        skillName,
        row: rowNumber,
        column: columnNumber,
      });
    }

    for (const [columnNumber, label] of SKIPPED_EXCEL_COLUMNS) {
      const raw = text(sheet.getCell(rowNumber, columnNumber)).trim();
      if (raw && !parseRating(raw)) {
        invalidValues.push({ row: rowNumber, column: columnNumber, label, value: raw });
      }
    }
  }

  if (!dryRun) {
    await prisma.$transaction(
      items.map((item) =>
        prisma.employeeSkill.upsert({
          where: { employeeId_skillId: { employeeId: item.employeeId, skillId: item.skillId } },
          update: { rating: item.rating, ratingLabel: item.ratingLabel },
          create: {
            employeeId: item.employeeId,
            skillId: item.skillId,
            rating: item.rating,
            ratingLabel: item.ratingLabel,
          },
        }),
      ),
    );
  }

  const dbNames = new Set(employees.map((emp) => emp.name));
  const dbEmployeesWithoutExcel = [...dbNames].filter((name) => !matchedEmployees.has(name)).sort();
  const summary = {
    mode: dryRun ? "dry-run" : "applied",
    workbook: xlsxPath,
    worksheet: sheet.name,
    matchedEmployees: matchedEmployees.size,
    valuesToUpsert: items.length,
    skippedColumns: [...SKIPPED_EXCEL_COLUMNS.values()],
    unmatchedExcelEmployees: unmatchedEmployees,
    dbEmployeesWithoutExcel,
    invalidValues,
  };

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
