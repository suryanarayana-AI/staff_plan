import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const DEADLINE_MARKS = new Set(["", "ON_TIME", "LATE_SEND", "OVER_CUSTOMER"]);

function normalizeDeadlineMark(value: unknown) {
  return typeof value === "string" && DEADLINE_MARKS.has(value) ? value : "";
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  const where: Record<string, unknown> = {};

  if (startDate && endDate) {
    where.OR = [
      {
        startDate: { lte: new Date(endDate) },
        endDate: { gte: new Date(startDate) },
      },
    ];
  }

  const assignments = await prisma.assignment.findMany({
    where,
    include: {
      employee: true,
      project: true,
    },
    orderBy: { startDate: "asc" },
  });

  return NextResponse.json(assignments);
}

export async function POST(req: NextRequest) {
  const body = await req.json();

  const assignment = await prisma.assignment.create({
    data: {
      employeeId: body.employeeId,
      projectId: body.projectId || null,
      type: body.type || "PROJECT",
      startDate: new Date(body.startDate),
      endDate: new Date(body.endDate),
      notes: body.notes || "",
      deadlineMark: normalizeDeadlineMark(body.deadlineMark),
      createdById: body.createdById || null,
    },
    include: {
      employee: true,
      project: true,
    },
  });

  return NextResponse.json(assignment);
}
