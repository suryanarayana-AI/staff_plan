import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensurePlanningProjectForAuftrag } from "@/lib/auftragPlanningProjects";

// POST /api/planning/generate-from-onprocess
// Otomatis membuat/memperbarui ganttbar Planning dari auftrag berstatus
// ON_PROCESS:
//   • employee  = nama Coordinator auftrag (dicocokkan ke Employee)
//   • project   = project Planning terkait auftrag (linkedProject)
//   • end (kanan) = To Customer (datenabgabe)
//   • panjang    = COLLUM kolom (nilai tersimpan), dihitung mundur ke kiri
//                  HANYA hari kerja (Sabtu-Minggu dilewati)
//   • start (kiri) = (COLLUM − 1) hari kerja sebelum To Customer
// Idempoten: kalau sudah ada bar untuk (project, employee) → di-update; else dibuat.

const AUTO_NOTE = "Auto: On Process (To Customer − COLLUM)";

function startOfDayLocal(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function isWeekend(d: Date): boolean {
  const w = d.getDay();
  return w === 0 || w === 6;
}
/** Geser ke hari kerja terdekat KE BELAKANG (weekend → Jumat sebelumnya). */
function clampToWeekdayBack(d: Date): Date {
  const x = startOfDayLocal(d);
  while (isWeekend(x)) x.setDate(x.getDate() - 1);
  return x;
}
/** Mundur n HARI KERJA dari `end` (Sabtu-Minggu tidak dihitung). */
function subtractWorkdays(end: Date, n: number): Date {
  const x = new Date(end);
  let remaining = Math.max(0, n);
  while (remaining > 0) {
    x.setDate(x.getDate() - 1);
    if (!isWeekend(x)) remaining--;
  }
  return x;
}
function norm(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}
/** Ambil Coordinator PERTAMA — field bisa berisi banyak nama
 *  ("Ajas, Alink, Angga" / "Ajas / Alink"). Pakai yang paling awal. */
function firstCoordinator(raw: string): string {
  return raw.split(/[,/;&]/)[0].trim();
}

export async function POST() {
  const auftraege = await prisma.auftrag.findMany({ where: { status: "ON_PROCESS" } });
  const employees = await prisma.employee.findMany();
  const empByName = new Map<string, string>();
  for (const e of employees) empByName.set(norm(e.name), e.id);

  const result = {
    created: 0,
    updated: 0,
    skipped: [] as { auftrag: string; reason: string }[],
  };

  for (const a of auftraege) {
    const label = a.projektNo || a.auftragNr;
    const coordName = firstCoordinator(a.coordinatorManual?.trim() || a.coordinator?.trim() || "");
    if (!coordName) {
      result.skipped.push({ auftrag: label, reason: "tanpa Coordinator" });
      continue;
    }
    const employeeId = empByName.get(norm(coordName));
    if (!employeeId) {
      result.skipped.push({ auftrag: label, reason: `Coordinator "${coordName}" tidak cocok dengan employee` });
      continue;
    }
    if (!a.datenabgabe) {
      result.skipped.push({ auftrag: label, reason: "To Customer (datenabgabe) kosong" });
      continue;
    }
    const collum = a.collum || 0;
    if (collum <= 0) {
      result.skipped.push({ auftrag: label, reason: "COLLUM 0/kosong" });
      continue;
    }

    // Pastikan project Planning ada & ter-link.
    let projectId = a.linkedProjectId;
    if (!projectId) {
      const proj = await ensurePlanningProjectForAuftrag(prisma, a);
      projectId = proj?.id ?? null;
    }
    if (!projectId) {
      result.skipped.push({ auftrag: label, reason: "tidak ada project Planning" });
      continue;
    }

    const end = clampToWeekdayBack(new Date(a.datenabgabe));
    const start = subtractWorkdays(end, collum - 1);

    const existing = await prisma.assignment.findFirst({ where: { projectId, employeeId } });
    if (existing) {
      await prisma.assignment.update({
        where: { id: existing.id },
        data: { startDate: start, endDate: end, notes: AUTO_NOTE },
      });
      result.updated++;
    } else {
      await prisma.assignment.create({
        data: { employeeId, projectId, type: "PROJECT", startDate: start, endDate: end, notes: AUTO_NOTE },
      });
      result.created++;
    }
  }

  return NextResponse.json(result);
}
