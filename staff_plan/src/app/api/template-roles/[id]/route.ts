import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  const role = await prisma.templateRole.update({
    where: { id },
    data: body,
    include: { requiredSkill: true },
  });
  return NextResponse.json(role);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await prisma.templateRole.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
