import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type PointValue = "1" | "2" | "3" | "4" | "5" | "M" | "W";

function parsePoint(value: unknown): { rating: number; ratingLabel: string } | null {
  if (value === "M") return { rating: 6, ratingLabel: "M" };
  if (value === "W") return { rating: 6, ratingLabel: "W" };
  if (["1", "2", "3", "4", "5"].includes(String(value))) {
    return { rating: Number(value), ratingLabel: "" };
  }
  return null;
}

function parseYear(value: unknown) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100
    ? year
    : new Date().getFullYear();
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const skillId = typeof body.skillId === "string" ? body.skillId.trim() : "";
  const year = parseYear(body.year);
  const employeeIds: string[] = Array.isArray(body.employeeIds)
    ? Array.from(
        new Set<string>(
          body.employeeIds
            .filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
            .map((id: string) => id.trim()),
        ),
      )
    : [];
  const value = body.value as PointValue | undefined;
  const parsed = parsePoint(value);

  if (!skillId) {
    return NextResponse.json({ error: "Skill wajib dipilih." }, { status: 400 });
  }

  if (employeeIds.length === 0) {
    return NextResponse.json({ error: "Minimal satu staff wajib dipilih." }, { status: 400 });
  }

  if (!parsed) {
    return NextResponse.json({ error: "Point wajib 1, 2, 3, 4, 5, M, atau W." }, { status: 400 });
  }

  const skill = await prisma.skill.findUnique({ where: { id: skillId }, select: { id: true } });
  if (!skill) {
    return NextResponse.json({ error: "Skill tidak ditemukan." }, { status: 404 });
  }

  const activeEmployees = await prisma.employee.findMany({
    where: {
      id: { in: employeeIds },
      status: "ACTIVE",
    },
    select: { id: true },
  });
  const activeEmployeeIds = activeEmployees.map((employee) => employee.id);

  if (activeEmployeeIds.length !== employeeIds.length) {
    return NextResponse.json({ error: "Sebagian staff tidak ditemukan atau tidak aktif." }, { status: 400 });
  }

  const items = await prisma.$transaction(
    activeEmployeeIds.map((employeeId) =>
      prisma.employeeSkill.upsert({
        where: { employeeId_skillId_year: { employeeId, skillId, year } },
        update: parsed,
        create: {
          employeeId,
          skillId,
          year,
          ...parsed,
        },
      }),
    ),
  );

  return NextResponse.json({
    saved: items.length,
    items: items.map((item) => ({
      id: item.id,
      employeeId: item.employeeId,
      skillId: item.skillId,
      year: item.year,
      rating: item.rating,
      ratingLabel: item.ratingLabel,
    })),
  });
}
