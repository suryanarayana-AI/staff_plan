import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireWriter, getCurrentUser } from "@/lib/authz";
import { publish } from "@/lib/eventBus";

const STRING_FIELDS = [
  "id", "auftragNr", "projektNo", "projektort", "projektname", "adresse",
  "bereichsleitung", "prioritaet", "projekttyp", "schwierigkeitsgrad",
  "messverfahren", "cadSystem", "coordinator", "format", "lod",
  "bemerkungen", "fixpunkte", "scanning", "farbmodus", "besprechungMMU",
  "besprechungACS", "titelblat", "hotlink", "specialistAtap",
  "specialistFenster", "specialistUmgebung", "specialistTangga",
  "specialistStahl", "specialistPipa", "specialistLantai", "highlightInfo",
  "postScript", "overtimeNote", "overdateNote", "docType", "sourceFilename",
  "rowColor", "coordinatorManual", "ket", "confidenceJson", "status",
  "linkedProjectId", "auftragPdfPath", "projectInfoPdfPath",
] as const;

const INT_FIELDS = [
  "budgetBL", "budgetPL", "budgetDS", "budgetMMU", "budget3D", "budget2D",
  "hoursTotal", "collum", "timeNeeded", "kelebihan",
] as const;

const DATE_FIELDS = [
  "aufnahmeVon", "aufnahmeBis", "datenToAsia", "datenFromAsia", "datenabgabe",
  "tanggalMulai", "completedAt", "piUploadedAt", "createdAt",
] as const;

function restorePayload(row: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {};

  for (const key of STRING_FIELDS) {
    if (row[key] !== undefined) data[key] = row[key] === null ? null : String(row[key]);
  }

  for (const key of INT_FIELDS) {
    if (row[key] !== undefined) data[key] = Number(row[key]) || 0;
  }

  for (const key of DATE_FIELDS) {
    if (row[key] === undefined) continue;
    if (!row[key]) {
      data[key] = null;
      continue;
    }
    const parsed = new Date(String(row[key]));
    if (!Number.isNaN(parsed.getTime())) data[key] = parsed;
  }

  if (row.video !== undefined) data.video = Boolean(row.video);

  return data;
}

export async function POST(req: NextRequest) {
  const guard = await requireWriter();
  if (guard) return guard;

  const body = await req.json().catch(() => null) as { rows?: Record<string, unknown>[] } | null;
  const rows = Array.isArray(body?.rows) ? body.rows : [];

  if (rows.length === 0) {
    return NextResponse.json({ error: "rows is required" }, { status: 400 });
  }

  const restored = [];

  try {
    for (const row of rows) {
      const data = restorePayload(row);
      if (!data.id || !data.auftragNr) {
        return NextResponse.json({ error: "id and auftragNr are required" }, { status: 400 });
      }

      const restoredRow = await prisma.auftrag.create({
        data: data as Parameters<typeof prisma.auftrag.create>[0]["data"],
        include: { linkedProject: true },
      });
      restored.push(restoredRow);
    }

    const me = await getCurrentUser();
    publish(
      "auftrag.restored",
      { count: restored.length, ids: restored.map((row) => row.id) },
      me?.name,
    );

    return NextResponse.json({ ok: true, restored });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Gagal restore Auftrag.",
        detail: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
