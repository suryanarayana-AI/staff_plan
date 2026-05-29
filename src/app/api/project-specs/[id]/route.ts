import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const fullInclude = {
  project: true,
  template: { include: { budgetTier: true, roles: { include: { requiredSkill: true } } } },
  requirements: { include: { skill: true, assignedEmployee: true }, orderBy: { createdAt: "asc" as const } },
};

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const spec = await prisma.projectSpec.findUnique({ where: { id }, include: fullInclude });
  if (!spec) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(spec);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (body.totalHours !== undefined) data.totalHours = body.totalHours;
  if (body.startDate !== undefined) data.startDate = body.startDate ? new Date(body.startDate) : null;
  if (body.endDate !== undefined) data.endDate = body.endDate ? new Date(body.endDate) : null;
  if (body.status) data.status = body.status;

  const spec = await prisma.projectSpec.update({ where: { id }, data, include: fullInclude });
  return NextResponse.json(spec);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await prisma.projectSpec.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
