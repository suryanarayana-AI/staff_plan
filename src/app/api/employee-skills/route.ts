import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function parseYear(value: unknown) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100
    ? year
    : new Date().getFullYear();
}

export async function GET(req: NextRequest) {
  const year = parseYear(req.nextUrl.searchParams.get("year"));
  const ratings = await prisma.employeeSkill.findMany({
    where: { year },
    include: { skill: true, employee: true },
    orderBy: [{ employee: { order: "asc" } }, { skill: { order: "asc" } }],
  });
  return NextResponse.json(ratings);
}

// Bulk upsert: accepts { items: { employeeId, skillId, rating, ratingLabel }[] }
export async function POST(req: NextRequest) {
  const body = await req.json();
  const year = parseYear(body.year);
  const items: { employeeId: string; skillId: string; rating: number; ratingLabel: string }[] = body.items || [];

  const results = await prisma.$transaction(
    items.map((item) =>
      prisma.employeeSkill.upsert({
        where: { employeeId_skillId_year: { employeeId: item.employeeId, skillId: item.skillId, year } },
        update: { rating: item.rating, ratingLabel: item.ratingLabel || "" },
        create: {
          employeeId: item.employeeId,
          skillId: item.skillId,
          year,
          rating: item.rating,
          ratingLabel: item.ratingLabel || "",
        },
      })
    )
  );

  return NextResponse.json({ saved: results.length });
}

export async function DELETE(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const employeeId = typeof body.employeeId === "string" ? body.employeeId : "";
  const skillId = typeof body.skillId === "string" ? body.skillId : "";
  const year = parseYear(body.year);

  if (!employeeId || !skillId) {
    return NextResponse.json({ error: "employeeId and skillId are required" }, { status: 400 });
  }

  const result = await prisma.employeeSkill.deleteMany({
    where: { employeeId, skillId, year },
  });

  return NextResponse.json({ deleted: result.count });
}
