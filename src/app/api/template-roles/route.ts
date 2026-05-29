import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const roles = await prisma.templateRole.findMany({
    orderBy: { order: "asc" },
    include: { requiredSkill: true },
  });
  return NextResponse.json(roles);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const role = await prisma.templateRole.create({
    data: {
      templateId: body.templateId,
      roleName: body.roleName,
      requiredSkillId: body.requiredSkillId || null,
      minRating: body.minRating ?? 2,
      order: body.order ?? 0,
    },
    include: { requiredSkill: true },
  });
  return NextResponse.json(role);
}
