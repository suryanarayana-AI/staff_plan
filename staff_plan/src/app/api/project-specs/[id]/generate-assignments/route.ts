import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  // body.assignments: { requirementId, employeeId, startDate, endDate }[]

  const spec = await prisma.projectSpec.findUnique({
    where: { id },
    include: {
      project: true,
      template: { include: { budgetTier: true } },
      requirements: { include: { skill: true } },
    },
  });

  if (!spec) return NextResponse.json({ error: "Spec not found" }, { status: 404 });

  const assignments = body.assignments as {
    requirementId: string;
    employeeId: string;
    startDate: string;
    endDate: string;
  }[];

  const created = [];

  for (const a of assignments) {
    const requirement = spec.requirements.find((r) => r.id === a.requirementId);
    const roleName = requirement?.roleName || "";
    const skillName = requirement?.skill?.name || "";
    const tierName = spec.template.budgetTier.name;
    const tmplName = spec.template.name;

    // Create the Assignment record
    const assignment = await prisma.assignment.create({
      data: {
        employeeId: a.employeeId,
        projectId: spec.projectId,
        type: "PROJECT",
        startDate: new Date(a.startDate),
        endDate: new Date(a.endDate),
        notes: `[Auto] ${tierName} - ${tmplName} - ${roleName} (${skillName})`,
      },
      include: { employee: true, project: true },
    });

    // Update the requirement with assigned employee
    await prisma.projectSpecRequirement.update({
      where: { id: a.requirementId },
      data: { assignedEmployeeId: a.employeeId },
    });

    created.push(assignment);
  }

  // Update spec status
  await prisma.projectSpec.update({
    where: { id },
    data: { status: "ASSIGNED" },
  });

  return NextResponse.json(created);
}
