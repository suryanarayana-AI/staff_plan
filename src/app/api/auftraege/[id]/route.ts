import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireWriter, getCurrentUser } from "@/lib/authz";
import { publish } from "@/lib/eventBus";
import { ensurePlanningProjectForAuftrag, isPlanningAuftragStatus } from "@/lib/auftragPlanningProjects";

const ALLOWED_STATUS = new Set([
  "AUFTRAG",
  "PROJECT_INFO",
  "READY",
  "ON_PROCESS",
  "NILAI_STAFF",
  "SELESAI",
]);

const STATUS_TO_DOC_TYPE: Record<string, string> = {
  AUFTRAG: "auftrag",
  PROJECT_INFO: "project_info",
  READY: "project_info",
  ON_PROCESS: "project_info",
  NILAI_STAFF: "project_info",
  SELESAI: "project_info",
};

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auftrag = await prisma.auftrag.findUnique({ where: { id }, include: { linkedProject: true } });
  if (!auftrag) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(auftrag);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireWriter();
  if (guard) return guard;
  const { id } = await params;
  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (body.status !== undefined) {
    const nextStatus = String(body.status);

    if (!ALLOWED_STATUS.has(nextStatus)) {
      return NextResponse.json(
        { error: "Status tidak valid." },
        { status: 400 }
      );
    }

    data.status = nextStatus;
    data.docType = STATUS_TO_DOC_TYPE[nextStatus] ?? "project_info";
  } 

  const stringFields = [
    "auftragNr", "projektNo", "projektort", "projektname", "adresse",
    "bereichsleitung", "prioritaet", "projekttyp",
    "schwierigkeitsgrad", "messverfahren", "cadSystem", "coordinator",
    "format", "lod", "bemerkungen", "status",
    "titelblat", "hotlink",
    "specialistAtap", "specialistFenster", "specialistUmgebung",
    "specialistTangga", "specialistStahl", "specialistPipa", "specialistLantai",
    "highlightInfo", "postScript", "overtimeNote", "overdateNote",
    "confidenceJson",
    // Webapp-port fields
    "docType", "sourceFilename", "rowColor", "coordinatorManual", "ket",
  ];
  for (const f of stringFields) { if (body[f] !== undefined) data[f] = body[f]; }

  const intFields = [
    "budgetBL", "budgetPL", "budgetDS", "budgetMMU",
    "budget3D", "budget2D", "hoursTotal", "collum", "timeNeeded", "kelebihan",
  ];
  for (const f of intFields) { if (body[f] !== undefined) data[f] = Number(body[f]); }

  const dateFields = ["aufnahmeVon", "aufnahmeBis", "datenToAsia", "datenFromAsia", "datenabgabe", "tanggalMulai", "completedAt"];
  for (const f of dateFields) { if (body[f] !== undefined) data[f] = body[f] ? new Date(body[f]) : null; }

  if (body.video !== undefined) data.video = Boolean(body.video);
  if (body.linkedProjectId !== undefined) data.linkedProjectId = body.linkedProjectId || null;
  if (body.auftragPdfPath !== undefined) data.auftragPdfPath = body.auftragPdfPath || null;
  if (body.projectInfoPdfPath !== undefined) data.projectInfoPdfPath = body.projectInfoPdfPath || null;

  // Auto-manage completedAt: set saat status → SELESAI, clear saat keluar dari
  // SELESAI. Port dari logika webapp `completedAt` (lihat schema comment).
  if (body.status !== undefined) {
    const existing = await prisma.auftrag.findUnique({ where: { id }, select: { status: true, completedAt: true } });
    if (existing) {
      if (body.status === "SELESAI" && existing.status !== "SELESAI") {
        data.completedAt = new Date();
      } else if (body.status !== "SELESAI" && existing.status === "SELESAI") {
        data.completedAt = null;
      }
    }
  }

  let auftrag = await prisma.auftrag.update({ where: { id }, data, include: { linkedProject: true } });
  if (isPlanningAuftragStatus(auftrag.status)) {
    await ensurePlanningProjectForAuftrag(prisma, auftrag);
    auftrag = await prisma.auftrag.findUnique({ where: { id }, include: { linkedProject: true } }) ?? auftrag;
  }
  const me = await getCurrentUser();
  publish("auftrag.updated", { id: auftrag.id, auftragNr: auftrag.auftragNr }, me?.name);
  return NextResponse.json(auftrag);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireWriter();
  if (guard) return guard;
  const { id } = await params;
  const before = await prisma.auftrag.findUnique({ where: { id }, select: { auftragNr: true } });
  await prisma.auftrag.delete({ where: { id } });
  const me = await getCurrentUser();
  publish("auftrag.deleted", { id, auftragNr: before?.auftragNr ?? "" }, me?.name);
  return NextResponse.json({ ok: true });
}
