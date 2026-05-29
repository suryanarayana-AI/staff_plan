/**
 * GET /api/auftraege/export → download workbook .xlsx (multi-sheet, satu per
 * status). Query opsional `?sort=STATUS:field:dir,...` untuk sinkronisasi sort
 * dengan tampilan UI (per status).
 *
 *   contoh: ?sort=AUFTRAG:datenToAsia:desc,READY:tanggalMulai:asc
 */

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildAuftragWorkbook, type SortOverrides } from "@/lib/auftragExport";
import type { Auftrag } from "@/types";

function parseSortQuery(s: string | null): SortOverrides {
  if (!s) return {};
  const out: SortOverrides = {};
  for (const part of s.split(",")) {
    const [status, field, dir] = part.split(":");
    if (!status || !field) continue;
    if (dir !== "asc" && dir !== "desc") continue;
    out[status] = { field, dir };
  }
  return out;
}

export async function GET(req: NextRequest) {
  const sortOverrides = parseSortQuery(req.nextUrl.searchParams.get("sort"));

  const auftraege = (await prisma.auftrag.findMany({
    orderBy: { createdAt: "desc" },
  })) as unknown as Auftrag[];

  const buf = await buildAuftragWorkbook(auftraege, sortOverrides);
  const stamp = new Date().toISOString().slice(0, 10);

  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="auftraege-${stamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
