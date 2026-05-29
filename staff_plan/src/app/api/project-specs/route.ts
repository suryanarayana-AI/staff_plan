import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const specs = await prisma.projectSpec.findMany({
    include: {
      project: true,
      template: { include: { budgetTier: true, roles: { include: { requiredSkill: true } } } },
      requirements: { include: { skill: true, assignedEmployee: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(specs);
}

export async function POST(req: NextRequest) {
  const body = await req.json();

  // Create spec and auto-generate requirements from template roles
  const template = await prisma.budgetTemplate.findUnique({
    where: { id: body.templateId },
    include: { roles: true },
  });

  if (!template) return NextResponse.json({ error: "Template not found" }, { status: 404 });

  const spec = await prisma.projectSpec.create({
    data: {
      projectId: body.projectId,
      templateId: body.templateId,
      totalHours: body.totalHours || 0,
      startDate: body.startDate ? new Date(body.startDate) : null,
      endDate: body.endDate ? new Date(body.endDate) : null,
      status: "DRAFT",
      requirements: {
        create: template.roles.map((role) => ({
          skillId: role.requiredSkillId || "",
          roleName: role.roleName,
          minRating: role.minRating,
          hours: 0,
        })).filter((r) => r.skillId !== ""),
      },
    },
    include: {
      project: true,
      template: { include: { budgetTier: true, roles: { include: { requiredSkill: true } } } },
      requirements: { include: { skill: true, assignedEmployee: true } },
    },
  });

  return NextResponse.json(spec);
}
