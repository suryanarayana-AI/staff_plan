import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const DEADLINE_MARKS = new Set(["", "ON_TIME", "LATE_SEND", "OVER_CUSTOMER"]);

function normalizeDeadlineMark(value: unknown) {
  return typeof value === "string" && DEADLINE_MARKS.has(value) ? value : "";
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await req.json();

  const data: Record<string, unknown> = {};
  if (body.startDate) data.startDate = new Date(body.startDate);
  if (body.endDate) data.endDate = new Date(body.endDate);
  if (body.employeeId) data.employeeId = body.employeeId;
  if (body.type) data.type = body.type;
  if (body.notes !== undefined) data.notes = body.notes;
  if (body.deadlineMark !== undefined) data.deadlineMark = normalizeDeadlineMark(body.deadlineMark);
  if (body.projectId !== undefined) data.projectId = body.projectId;

  const assignment = await prisma.assignment.update({
    where: { id },
    data,
    include: { employee: true, project: true },
  });

  return NextResponse.json(assignment);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await prisma.assignment.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
