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

  const uploadsDir = path.join(process.cwd(), "public", "uploads", "auftraege");
  await mkdir(uploadsDir, { recursive: true });

  const fileName = `${id}-auftrag.pdf`;
  const filePath = path.join(uploadsDir, fileName);
  await writeFile(filePath, Buffer.from(await file.arrayBuffer()));

  const auftrag = await prisma.auftrag.update({
    where: { id },
    data: { auftragPdfPath: `/uploads/auftraege/${fileName}` },
    include: { linkedProject: true },
  });

  return NextResponse.json(auftrag);
}
