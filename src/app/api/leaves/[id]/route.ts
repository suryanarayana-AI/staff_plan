import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const VALID_TYPES = new Set(["SAKIT", "CUTI", "IZIN_PRIBADI", "DINAS_LUAR"]);
const VALID_STATUSES = new Set(["PENDING", "APPROVED", "REJECTED"]);

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await req.json();

  const data: Record<string, unknown> = {};
  if (body.date) data.date = new Date(body.date);
  if (Number.isFinite(body.startMinute)) data.startMinute = body.startMinute;
  if (Number.isFinite(body.endMinute)) data.endMinute = body.endMinute;
  if (body.leaveType) {
    if (!VALID_TYPES.has(body.leaveType)) {
      return NextResponse.json({ error: "Invalid leaveType" }, { status: 400 });
    }
    data.leaveType = body.leaveType;
  }
  if (body.reason !== undefined) data.reason = body.reason;
  if (body.employeeId) data.employeeId = body.employeeId;
  if (body.status !== undefined) {
    if (!VALID_STATUSES.has(body.status)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    data.status = body.status;
    // Stamp the decision timestamp when transitioning out of PENDING
    if (body.status !== "PENDING") {
      data.decidedAt = new Date();
      if (body.decidedById) data.decidedById = body.decidedById;
    } else {
      data.decidedAt = null;
      data.decidedById = null;
    }
  }

  // Validate time range if either end was provided
  if (Number.isFinite(body.startMinute) || Number.isFinite(body.endMinute)) {
    const existing = await prisma.leaveRecord.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const s = Number.isFinite(body.startMinute) ? body.startMinute : existing.startMinute;
    const e = Number.isFinite(body.endMinute) ? body.endMinute : existing.endMinute;
    if (s < 0 || e > 1440 || s >= e) {
      return NextResponse.json({ error: "Invalid time range" }, { status: 400 });
    }

    // Overlap check against other leaves on same day for same employee
    const empId = (body.employeeId as string) || existing.employeeId;
    const date = body.date ? new Date(body.date) : existing.date;
    const others = await prisma.leaveRecord.findMany({
      where: { employeeId: empId, date, NOT: { id } },
    });
    const clash = others.find((o) => s < o.endMinute && e > o.startMinute);
    if (clash) {
      return NextResponse.json({ error: "Izin bentrok dengan record lain" }, { status: 409 });
    }
  }

  const leave = await prisma.leaveRecord.update({
    where: { id },
    data,
    include: { employee: true },
  });
  return NextResponse.json(leave);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await prisma.leaveRecord.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
