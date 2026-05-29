import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const VALID_TYPES = new Set(["SAKIT", "CUTI", "IZIN_PRIBADI", "DINAS_LUAR"]);
const VALID_STATUSES = new Set(["PENDING", "APPROVED", "REJECTED"]);

// Workday window — must match WORK_DAY_START_MIN / WORK_DAY_END_MIN in gantt-utils
const WORK_DAY_START = 480;   // 08:00
const WORK_DAY_END = 1020;    // 17:00

function atStartOfDayUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  const where: Record<string, unknown> = {};
  if (startDate && endDate) {
    where.date = { gte: new Date(startDate), lte: new Date(endDate) };
  }

  const leaves = await prisma.leaveRecord.findMany({
    where,
    include: { employee: true },
    orderBy: [{ date: "asc" }, { startMinute: "asc" }],
  });
  return NextResponse.json(leaves);
}

export async function POST(req: NextRequest) {
  const body = await req.json();

  const employeeId: string = body.employeeId;
  const leaveType: string = body.leaveType || "IZIN_PRIBADI";
  const startMinute: number = Number.isFinite(body.startMinute) ? body.startMinute : WORK_DAY_START;
  const endMinute: number = Number.isFinite(body.endMinute) ? body.endMinute : WORK_DAY_END;
  const reason: string = body.reason || "";
  const status: string = body.status && VALID_STATUSES.has(body.status) ? body.status : "PENDING";
  const startDate = body.startDate ? new Date(body.startDate) : null;
  const endDate = body.endDate ? new Date(body.endDate) : startDate;

  if (!employeeId || !startDate) {
    return NextResponse.json({ error: "employeeId and startDate are required" }, { status: 400 });
  }
  if (!VALID_TYPES.has(leaveType)) {
    return NextResponse.json({ error: "Invalid leaveType" }, { status: 400 });
  }
  if (startMinute < 0 || endMinute > 1440 || startMinute >= endMinute) {
    return NextResponse.json({ error: "Invalid time range" }, { status: 400 });
  }

  const startUTC = atStartOfDayUTC(startDate);
  const endUTC = atStartOfDayUTC(endDate!);
  const isRange = startUTC.getTime() !== endUTC.getTime();

  // Multi-day range must be full-day — partial hours only make sense for single day
  if (isRange && (startMinute !== WORK_DAY_START || endMinute !== WORK_DAY_END)) {
    return NextResponse.json(
      { error: "Range multi-hari harus full day (08:00 – 17:00)" },
      { status: 400 },
    );
  }

  const dates: Date[] = [];
  for (let t = startUTC.getTime(); t <= endUTC.getTime(); t += 86400000) {
    dates.push(new Date(t));
  }

  // Overlap check: interval intersection per day
  const existing = await prisma.leaveRecord.findMany({
    where: { employeeId, date: { in: dates } },
  });
  for (const d of dates) {
    const sameDay = existing.filter((e) => e.date.getTime() === d.getTime());
    const clash = sameDay.find((e) => startMinute < e.endMinute && endMinute > e.startMinute);
    if (clash) {
      return NextResponse.json(
        {
          error: `Izin bentrok pada ${d.toISOString().slice(0, 10)} (${minFmt(clash.startMinute)}–${minFmt(clash.endMinute)})`,
        },
        { status: 409 },
      );
    }
  }

  const created = await prisma.$transaction(
    dates.map((date) =>
      prisma.leaveRecord.create({
        data: {
          employeeId,
          date,
          startMinute,
          endMinute,
          leaveType,
          status,
          reason,
          createdById: body.createdById || null,
        },
        include: { employee: true },
      }),
    ),
  );

  return NextResponse.json(created.length === 1 ? created[0] : created);
}

function minFmt(m: number): string {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
