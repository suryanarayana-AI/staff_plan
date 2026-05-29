import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  const template = await prisma.budgetTemplate.update({
    where: { id },
    data: body,
    include: { roles: { include: { requiredSkill: true } } },
  });
  return NextResponse.json(template);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await prisma.budgetTemplate.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
