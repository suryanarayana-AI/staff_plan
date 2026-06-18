import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const spec = await prisma.projectSpec.findUnique({
    where: { id },
    include: { requirements: { include: { skill: true } } },
  });

  if (!spec) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const matrixYear = spec.startDate?.getFullYear() ?? new Date().getFullYear();

  // For each requirement, find employees with matching skill >= minRating
  const suggestions = await Promise.all(
    spec.requirements.map(async (req) => {
      const matches = await prisma.employeeSkill.findMany({
        where: {
          year: matrixYear,
          skillId: req.skillId,
          rating: { gte: req.minRating },
          employee: { status: "ACTIVE" },
        },
        include: { employee: true },
        orderBy: { rating: "desc" },
      });

      // Calculate current load (overlapping assignments) for each candidate
      const candidates = await Promise.all(
        matches.map(async (m) => {
          let currentLoad = 0;
          if (spec.startDate && spec.endDate) {
            currentLoad = await prisma.assignment.count({
              where: {
                employeeId: m.employeeId,
                startDate: { lte: spec.endDate },
                endDate: { gte: spec.startDate },
              },
            });
          }
          return {
            employeeId: m.employeeId,
            employeeName: m.employee.name,
            rating: m.rating,
            ratingLabel: m.ratingLabel,
            currentLoad,
          };
        })
      );

      // Sort: higher rating first, then lower load
      candidates.sort((a, b) => b.rating - a.rating || a.currentLoad - b.currentLoad);

      return {
        requirementId: req.id,
        roleName: req.roleName,
        skillName: req.skill?.name || "Unknown",
        candidates,
      };
    })
  );

  return NextResponse.json(suggestions);
}
