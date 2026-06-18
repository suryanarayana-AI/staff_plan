import "dotenv/config";
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";

const DEFAULT_XLSX =
  "D:/DATA SRI (BACKUP)/SRI_ARIANTINI/APRIL 2026/Data_admin_new/SPEZIALISTEN - 21.05.26.xlsx";

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const keepExtraActive = args.has("--keep-extra-active");
const xlsxPath = process.argv.find((arg) => arg.toLowerCase().endsWith(".xlsx")) || DEFAULT_XLSX;
const matrixYear = new Date().getFullYear();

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
  [24, "Mastskelett"],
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
  [51, "Trainer"],
  [52, "Kontrolle/ Finishing"],
  [53, "BIMmTOOL"],
  [54, "2D"],
]);

const LEGACY_NAME_MAP = new Map([
  ["eko", "trieko"],
]);

const NEW_EMPLOYEE_POSITION_BY_NAME = new Map([
  ["Deny", "IT / Projektplanung"],
  ["Diah", "IT / Projektplanung"],
  ["Eva", "IT / Projektplanung"],
  ["Kurniawan", "Training"],
  ["Ruth", "Training"],
  ["Okta", "Training"],
  ["Pande", "Training"],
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

function cleanSpaces(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizeName(value) {
  return cleanSpaces(value).toLowerCase().replace(/\s+/g, "");
}

function cleanGroupName(value) {
  return cleanSpaces(value)
    .replace(/\s*\[[^\]]+\]\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRating(value) {
  const raw = cleanSpaces(value);
  if (!raw) return null;

  const upper = raw.toUpperCase();
  if (upper === "M") return { rating: 6, ratingLabel: "M" };
  if (upper === "W") return { rating: 6, ratingLabel: "W" };
  if (upper === "WM") return { rating: 6, ratingLabel: "M" };
  if (upper === "X") return { rating: 5, ratingLabel: "x" };

  const rating = Number.parseInt(raw, 10);
  if (!Number.isInteger(rating) || rating < 0 || rating > 6) return null;
  return { rating, ratingLabel: "" };
}

function parseDate(value) {
  const raw = cleanSpaces(value);
  const match = raw.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const yearRaw = Number(match[3]);
  const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
  return new Date(Date.UTC(year, month - 1, day));
}

function chunk(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

async function loadSource() {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(xlsxPath);
  const sheet = workbook.getWorksheet("Specialist List") || workbook.worksheets[0];
  if (!sheet) throw new Error("Workbook does not contain any worksheet.");

  const skills = [...EXCEL_SKILL_COLUMNS].map(([columnNumber, name], index) => ({
    columnNumber,
    name,
    category: cleanGroupName(text(sheet.getCell(13, columnNumber))) || name,
    description: cleanSpaces(text(sheet.getCell(14, columnNumber))),
    difficulty: cleanSpaces(text(sheet.getCell(12, columnNumber))).length,
    order: index,
  }));

  const employees = [];
  for (let rowNumber = 15; rowNumber <= sheet.rowCount; rowNumber++) {
    const rawNo = cleanSpaces(text(sheet.getCell(rowNumber, 1)));
    const rawName = cleanSpaces(text(sheet.getCell(rowNumber, 2)));
    if (!/^\d+$/.test(rawNo) || !rawName) continue;

    employees.push({
      rowNumber,
      excelNo: Number(rawNo),
      name: rawName,
      order: employees.length,
      startDate: parseDate(text(sheet.getCell(rowNumber, 3))),
    });
  }

  const ratings = [];
  const invalidValues = [];
  for (const employee of employees) {
    for (const skill of skills) {
      const raw = cleanSpaces(text(sheet.getCell(employee.rowNumber, skill.columnNumber)));
      if (!raw) continue;
      const parsed = parseRating(raw);
      if (!parsed) {
        invalidValues.push({
          row: employee.rowNumber,
          employeeName: employee.name,
          column: skill.columnNumber,
          skillName: skill.name,
          value: raw,
        });
        continue;
      }
      ratings.push({ employeeName: employee.name, skillName: skill.name, ...parsed });
    }
  }

  return { workbook, sheet, skills, employees, ratings, invalidValues };
}

async function main() {
  const source = await loadSource();
  const existingEmployees = await prisma.employee.findMany({
    select: { id: true, name: true, position: true, status: true, order: true },
  });
  const existingByNorm = new Map(existingEmployees.map((emp) => [normalizeName(emp.name), emp]));

  const employeePlan = [];
  const sourceEmployeeNames = new Set();
  for (const sourceEmployee of source.employees) {
    const sourceNorm = normalizeName(sourceEmployee.name);
    const legacyNorm = LEGACY_NAME_MAP.get(sourceNorm);
    const existing = existingByNorm.get(sourceNorm) || (legacyNorm ? existingByNorm.get(legacyNorm) : undefined);
    const position = existing?.position || NEW_EMPLOYEE_POSITION_BY_NAME.get(sourceEmployee.name) || "";

    employeePlan.push({
      source: sourceEmployee,
      existing,
      data: {
        name: sourceEmployee.name,
        position,
        status: "ACTIVE",
        order: sourceEmployee.order,
        startDate: sourceEmployee.startDate,
      },
    });
    sourceEmployeeNames.add(sourceEmployee.name);
  }

  const matchedExistingIds = new Set(employeePlan.map((item) => item.existing?.id).filter(Boolean));
  const extraActiveEmployees = existingEmployees.filter(
    (emp) => emp.status === "ACTIVE" && !matchedExistingIds.has(emp.id),
  );

  const skillPlan = source.skills;
  const existingSkills = await prisma.skill.findMany({ select: { id: true, name: true } });
  const existingSkillByName = new Map(existingSkills.map((skill) => [skill.name, skill]));

  const summary = {
    mode: dryRun ? "dry-run" : "applied",
    workbook: xlsxPath,
    worksheet: source.sheet.name,
    excelEmployees: source.employees.length,
    excelSkills: source.skills.length,
    excelRatings: source.ratings.length,
    employeeCreates: employeePlan.filter((item) => !item.existing).map((item) => item.source.name),
    employeeRenames: employeePlan
      .filter((item) => item.existing && item.existing.name !== item.source.name)
      .map((item) => ({ from: item.existing.name, to: item.source.name })),
    employeeOrderUpdates: employeePlan.filter((item) => item.existing?.order !== item.source.order).length,
    skillCreates: skillPlan.filter((skill) => !existingSkillByName.has(skill.name)).map((skill) => skill.name),
    extraActiveEmployees: extraActiveEmployees.map((emp) => emp.name),
    invalidValues: source.invalidValues,
  };

  if (dryRun) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  await prisma.$transaction(async (tx) => {
    const skillByName = new Map();
    for (const skill of skillPlan) {
      const saved = await tx.skill.upsert({
        where: { name: skill.name },
        update: {
          category: skill.category,
          description: skill.description,
          difficulty: skill.difficulty,
          order: skill.order,
        },
        create: {
          name: skill.name,
          category: skill.category,
          description: skill.description,
          difficulty: skill.difficulty,
          order: skill.order,
        },
      });
      skillByName.set(saved.name, saved);
    }

    const employeeByName = new Map();
    for (const item of employeePlan) {
      const saved = item.existing
        ? await tx.employee.update({ where: { id: item.existing.id }, data: item.data })
        : await tx.employee.create({ data: item.data });
      employeeByName.set(item.source.name, saved);
    }

    if (!keepExtraActive && extraActiveEmployees.length > 0) {
      await tx.employee.updateMany({
        where: { id: { in: extraActiveEmployees.map((emp) => emp.id) } },
        data: { status: "INACTIVE" },
      });
    }

    const employeeIds = [...employeeByName.values()].map((emp) => emp.id);
    const skillIds = [...skillByName.values()].map((skill) => skill.id);

    await tx.employeeSkill.deleteMany({
      where: {
        employeeId: { in: employeeIds },
        skillId: { in: skillIds },
        year: matrixYear,
      },
    });

    const ratingRows = source.ratings.map((rating) => ({
      employeeId: employeeByName.get(rating.employeeName).id,
      skillId: skillByName.get(rating.skillName).id,
      year: matrixYear,
      rating: rating.rating,
      ratingLabel: rating.ratingLabel,
    }));

    for (const rows of chunk(ratingRows, 500)) {
      await tx.employeeSkill.createMany({ data: rows });
    }
  });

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
