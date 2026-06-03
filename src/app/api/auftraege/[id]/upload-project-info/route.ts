import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/authz";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireWriter();
  if (guard) return guard;
  const { id } = await params;

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file || !file.name.toLowerCase().endsWith(".pdf")) {
    return NextResponse.json({ error: "Please upload a PDF file" }, { status: 400 });
  }

  const current = await prisma.auftrag.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const uploadsDir = path.join(process.cwd(), "public", "uploads", "auftraege");
  await mkdir(uploadsDir, { recursive: true });

  const fileName = `${id}-project-info.pdf`;
  const filePath = path.join(uploadsDir, fileName);
  await writeFile(filePath, Buffer.from(await file.arrayBuffer()));

  // Transition this Auftrag to PROJECT_INFO, stamp when PI arrived
  const auftrag = await prisma.auftrag.update({
    where: { id },
    data: {
      projectInfoPdfPath: `/uploads/auftraege/${fileName}`,
      piUploadedAt: new Date(),
      status: "PROJECT_INFO",
    },
    include: { linkedProject: true },
  });

  // Auto-DELETE baris Auftrag (status=AUFTRAG) lain dengan projektNo sama —
  // PI menggantikan Auftrag (fitur arsip dihapus; samakan dengan webapp).
  let deactivated = 0;
  if (current.projektNo) {
    const result = await prisma.auftrag.deleteMany({
      where: {
        projektNo: current.projektNo,
        id: { not: id },
        status: "AUFTRAG",
      },
    });
    deactivated = result.count;
  }

  return NextResponse.json({ auftrag, deactivated });
}
