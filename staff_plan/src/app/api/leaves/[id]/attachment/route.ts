import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir, unlink } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";

const MAX_BYTES = 8 * 1024 * 1024; // 8 MB cap — big enough for scanned surat dokter, small enough to keep dev.db backups sane
const ALLOWED_EXT = [".pdf", ".png", ".jpg", ".jpeg", ".webp"];

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "Tidak ada file" }, { status: 400 });

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) {
    return NextResponse.json(
      { error: `Format tidak didukung. Gunakan: ${ALLOWED_EXT.join(", ")}` },
      { status: 400 },
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "File melebihi 8 MB" }, { status: 400 });
  }

  const existing = await prisma.leaveRecord.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Leave not found" }, { status: 404 });

  const uploadsDir = path.join(process.cwd(), "public", "leave-attachments", id);
  await mkdir(uploadsDir, { recursive: true });

  const safeName = sanitizeFilename(file.name);
  const storedName = `${Date.now()}-${safeName}`;
  const filePath = path.join(uploadsDir, storedName);
  await writeFile(filePath, Buffer.from(await file.arrayBuffer()));

  // Delete previous attachment file on replace (best-effort; ignore errors)
  if (existing.attachmentPath) {
    const prev = path.join(process.cwd(), "public", existing.attachmentPath.replace(/^\//, ""));
    unlink(prev).catch(() => {});
  }

  const updated = await prisma.leaveRecord.update({
    where: { id },
    data: {
      attachmentPath: `/leave-attachments/${id}/${storedName}`,
      attachmentName: file.name,
    },
    include: { employee: true },
  });

  return NextResponse.json(updated);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const existing = await prisma.leaveRecord.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Leave not found" }, { status: 404 });

  if (existing.attachmentPath) {
    const file = path.join(process.cwd(), "public", existing.attachmentPath.replace(/^\//, ""));
    unlink(file).catch(() => {});
  }

  const updated = await prisma.leaveRecord.update({
    where: { id },
    data: { attachmentPath: null, attachmentName: null },
    include: { employee: true },
  });

  return NextResponse.json(updated);
}
