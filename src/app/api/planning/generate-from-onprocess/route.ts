import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  ensurePlanningProjectForAuftrag,
  firstCoordinator,
  normalizeName,
} from "@/lib/auftragPlanningProjects";
import { clampToWeekdayBack, subtractWorkdays } from "@/lib/workdays";

// POST /api/planning/generate-from-onprocess
// Otomatis membuat/memperbarui ganttbar Planning dari auftrag berstatus
// ON_PROCESS:
//   • employee  = nama Coordinator auftrag (dicocokkan ke Employee)
//   • project   = project Planning terkait auftrag (linkedProject)
//   • end (kanan) = tanggal Send (datenFromAsia); fallback To Customer
//                   (datenabgabe) kalau Send kosong
//   • panjang    = COLLUM kolom (nilai tersimpan), dihitung mundur ke kiri
//                  HANYA hari kerja (Sabtu-Minggu dilewati)
//   • start (kiri) = (COLLUM − 1) hari kerja sebelum anchor
// Idempoten: kalau sudah ada bar untuk (project, employee) → di-update; else dibuat.

const AUTO_NOTE = "Auto: On Process (Send − COLLUM)";

export async function POST() {
  const auftraege = await prisma.auftrag.findMany({ where: { status: "ON_PROCESS" } });
  const employees = await prisma.employee.findMany();
  const empByName = new Map<string, string>();
  for (const e of employees) empByName.set(normalizeName(e.name), e.id);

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
    const employeeId = empByName.get(normalizeName(coordName));
    if (!employeeId) {
      result.skipped.push({ auftrag: label, reason: `Coordinator "${coordName}" tidak cocok dengan employee` });
      continue;
    }
    // Anchor (tepi kanan bar) = tanggal Send (datenFromAsia). Fallback ke
    // To Customer (datenabgabe) bila Send belum diisi.
    const anchorDate = a.datenFromAsia ?? a.datenabgabe;
    if (!anchorDate) {
      result.skipped.push({ auftrag: label, reason: "tanggal Send (datenFromAsia) & To Customer kosong" });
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

    const end = clampToWeekdayBack(new Date(anchorDate));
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
