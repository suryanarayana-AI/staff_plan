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

  let body: Record<string, unknown>;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Body request tidak valid." },
      { status: 400 }
    );
  }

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
    "format", "lod", "bemerkungen",
    "titelblat", "hotlink",
    "specialistAtap", "specialistFenster", "specialistUmgebung",
    "specialistTangga", "specialistStahl", "specialistPipa", "specialistLantai",
    "highlightInfo", "postScript", "overtimeNote", "overdateNote",
    "confidenceJson",
    // Webapp-port fields
    "sourceFilename", "rowColor", "coordinatorManual", "ket",
  ];

  for (const f of stringFields) {
    if (body[f] !== undefined) {
      data[f] = body[f] === null ? null : String(body[f]);
    }
  }
  
  const intFields = [
    "budgetBL", "budgetPL", "budgetDS", "budgetMMU",
    "budget3D", "budget2D", "hoursTotal", "collum", "timeNeeded", "kelebihan",
    "spareRegister",
  ];

  for (const f of intFields) {
    if (body[f] !== undefined) {
      if (body[f] === "" || body[f] === null) {
        data[f] = null;
      } else {
        const value = Number(body[f]);

        if (Number.isNaN(value)) {
          return NextResponse.json(
            { error: `${f} harus berupa angka.`, value: body[f] },
            { status: 400 }
          );
        }

        data[f] = value;
      }
    }
  } 

  const dateFields = [
    "aufnahmeVon", "aufnahmeBis", "datenToAsia", "datenFromAsia",
    "datenabgabe", "tanggalMulai", "completedAt",
  ];

  for (const f of dateFields) {
    if (body[f] !== undefined) {
      if (!body[f]) {
        data[f] = null;
      } else {
        const date = new Date(body[f] as string | number | Date);

        if (Number.isNaN(date.getTime())) {
          return NextResponse.json(
            { error: `${f} bukan tanggal yang valid.`, value: body[f] },
            { status: 400 }
          );
        }

        data[f] = date;
      }
    }
  }

  if (body.video !== undefined) data.video = Boolean(body.video);
  if (body.linkedProjectId !== undefined) data.linkedProjectId = body.linkedProjectId || null;
  if (body.auftragPdfPath !== undefined) data.auftragPdfPath = body.auftragPdfPath || null;
  if (body.projectInfoPdfPath !== undefined) data.projectInfoPdfPath = body.projectInfoPdfPath || null;

  // Auto-manage completedAt: set saat status → SELESAI, clear saat keluar dari
  // SELESAI. Port dari logika webapp `completedAt` (lihat schema comment).
  if (body.status !== undefined) {
    const existing = await prisma.auftrag.findUnique({
      where: { id },
      select: { status: true, completedAt: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Auftrag tidak ditemukan.", id },
        { status: 404 }
      );
    }

    if (body.status === "SELESAI" && existing.status !== "SELESAI") {
      data.completedAt = new Date();
    } else if (body.status !== "SELESAI" && existing.status === "SELESAI") {
      data.completedAt = null;
    }
  }

  try {
    let auftrag = await prisma.auftrag.update({
      where: { id },
      data,
      include: { linkedProject: true },
    });

    if (isPlanningAuftragStatus(auftrag.status)) {
      await ensurePlanningProjectForAuftrag(prisma, auftrag);

      auftrag =
        (await prisma.auftrag.findUnique({
          where: { id },
          include: { linkedProject: true },
        })) ?? auftrag;
    }

    const me = await getCurrentUser();

    publish(
      "auftrag.updated",
      { id: auftrag.id, auftragNr: auftrag.auftragNr },
      me?.name
    );

    return NextResponse.json(auftrag);
  } catch (error) {
    console.error("PUT /api/auftraege/[id] failed:", {
      id,
      body,
      data,
      error,
    });

    return NextResponse.json(
      {
        error: "Gagal update Auftrag.",
        detail: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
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
