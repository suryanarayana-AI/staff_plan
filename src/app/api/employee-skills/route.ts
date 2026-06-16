import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const ratings = await prisma.employeeSkill.findMany({
    include: { skill: true, employee: true },
    orderBy: [{ employee: { order: "asc" } }, { skill: { order: "asc" } }],
  });
  return NextResponse.json(ratings);
}

// Bulk upsert: accepts { items: { employeeId, skillId, rating, ratingLabel }[] }
export async function POST(req: NextRequest) {
  const body = await req.json();
  const items: { employeeId: string; skillId: string; rating: number; ratingLabel: string }[] = body.items || [];

  const results = await prisma.$transaction(
    items.map((item) =>
      prisma.employeeSkill.upsert({
        where: { employeeId_skillId: { employeeId: item.employeeId, skillId: item.skillId } },
        update: { rating: item.rating, ratingLabel: item.ratingLabel || "" },
        create: {
          employeeId: item.employeeId,
          skillId: item.skillId,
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

  if (!employeeId || !skillId) {
    return NextResponse.json({ error: "employeeId and skillId are required" }, { status: 400 });
  }

  const result = await prisma.employeeSkill.deleteMany({
    where: { employeeId, skillId },
  });

  return NextResponse.json({ deleted: result.count });
}
