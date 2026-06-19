import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function parseStartDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await req.json();
  const startDate = parseStartDate(body.startDate);
  const data: {
    name?: string;
    position?: string;
    status?: string;
    startDate?: Date | null;
  } = {};

  if (typeof body.name === "string") data.name = body.name;
  if (typeof body.position === "string") data.position = body.position;
  if (typeof body.status === "string") data.status = body.status;
  if (startDate !== undefined) data.startDate = startDate;

  const employee = await prisma.employee.update({
    where: { id },
    data,
  });
  return NextResponse.json(employee);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await prisma.employee.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
