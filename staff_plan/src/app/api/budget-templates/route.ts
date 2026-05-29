import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const templates = await prisma.budgetTemplate.findMany({
    orderBy: { order: "asc" },
    include: { budgetTier: true, roles: { orderBy: { order: "asc" }, include: { requiredSkill: true } } },
  });
  return NextResponse.json(templates);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const template = await prisma.budgetTemplate.create({
    data: {
      budgetTierId: body.budgetTierId,
      name: body.name,
      description: body.description || "",
      order: body.order ?? 0,
    },
    include: { roles: { include: { requiredSkill: true } } },
  });
  return NextResponse.json(template);
}
