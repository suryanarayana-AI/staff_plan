import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { proposeStaffing } from "@/lib/staffingService";

const memberInclude = {
  members: { orderBy: { order: "asc" as const }, include: { employee: true } },
} as const;

const ts = (d: Date | null) => (d ? d.getTime() : 0);

// GET /api/staffing?auftragId=...  → ambil (atau buat) staffing DRAFT + proposal.
// collumBudget & anchorDate selalu disinkronkan dari Auftrag (sumber kebenaran).
export async function GET(req: NextRequest) {
  const auftragId = req.nextUrl.searchParams.get("auftragId");
  if (!auftragId) {
    return NextResponse.json({ error: "Query 'auftragId' wajib." }, { status: 400 });
  }

  const auftrag = await prisma.auftrag.findUnique({ where: { id: auftragId } });
  if (!auftrag) {
    return NextResponse.json({ error: "Auftrag tidak ditemukan." }, { status: 404 });
  }
  const anchor = auftrag.datenFromAsia ?? auftrag.datenabgabe ?? null;

  let staffing = await prisma.projectStaffing.findUnique({
    where: { auftragId },
    include: memberInclude,
  });

  if (!staffing) {
    staffing = await prisma.projectStaffing.create({
      data: { auftragId, anchorDate: anchor, collumBudget: auftrag.collum },
      include: memberInclude,
    });
  } else if (staffing.collumBudget !== auftrag.collum || ts(staffing.anchorDate) !== ts(anchor)) {
    staffing = await prisma.projectStaffing.update({
      where: { id: staffing.id },
      data: { collumBudget: auftrag.collum, anchorDate: anchor },
      include: memberInclude,
    });
  }

  const proposal = await proposeStaffing(prisma, staffing.id);
  return NextResponse.json({ staffing, proposal });
}
