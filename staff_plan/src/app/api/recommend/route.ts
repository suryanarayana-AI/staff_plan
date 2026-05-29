import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// ─── Types ───────────────────────────────────────────────
type SkillRequirement = {
  skillName: string;
  skillId?: string;
  minRating: number;
  roleName?: string;
};

type WeightConfig = {
  skill: number;      // 0-100, default 40
  availability: number; // 0-100, default 25
  workload: number;    // 0-100, default 20
  difficulty: number;  // 0-100, default 15
};

type RecommendRequest = {
  requirements: SkillRequirement[];
  startDate: string;
  endDate: string;
  weights?: Partial<WeightConfig>;
  difficulty?: "leicht" | "mittel" | "hoch";
  excludeEmployeeIds?: string[];
};

// ─── Defaults ────────────────────────────────────────────
const DEFAULT_WEIGHTS: WeightConfig = { skill: 40, availability: 25, workload: 20, difficulty: 15 };
const MAX_CONCURRENT_PROJECTS = 5;

// ─── POST /api/recommend ─────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const body: RecommendRequest = await req.json();
    const { requirements, startDate, endDate, difficulty = "mittel", excludeEmployeeIds = [] } = body;

    if (!requirements?.length || !startDate || !endDate) {
      return NextResponse.json({ error: "requirements, startDate, endDate are required" }, { status: 400 });
    }

    const w: WeightConfig = { ...DEFAULT_WEIGHTS, ...body.weights };
    const totalWeight = w.skill + w.availability + w.workload + w.difficulty;

    const start = new Date(startDate);
    const end = new Date(endDate);
    const projectDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

    // ── Fetch all active employees with their skills ──────
    const employees = await prisma.employee.findMany({
      where: { status: "ACTIVE", id: { notIn: excludeEmployeeIds } },
      include: {
        skills: { include: { skill: true } },
      },
    });

    // ── Fetch all assignments overlapping the date range ──
    const overlappingAssignments = await prisma.assignment.findMany({
      where: {
        startDate: { lte: end },
        endDate: { gte: start },
      },
      select: {
        employeeId: true,
        startDate: true,
        endDate: true,
      },
    });

    // ── Pre-compute per-employee availability & load ──────
    const empAssignments: Record<string, { startDate: Date; endDate: Date }[]> = {};
    const empProjectCount: Record<string, number> = {};

    for (const a of overlappingAssignments) {
      if (!empAssignments[a.employeeId]) empAssignments[a.employeeId] = [];
      empAssignments[a.employeeId].push(a);
    }

    // Count distinct active projects per employee
    const projectCounts = await prisma.assignment.groupBy({
      by: ["employeeId"],
      where: {
        startDate: { lte: end },
        endDate: { gte: start },
        type: "PROJECT",
      },
      _count: true,
    });
    for (const pc of projectCounts) {
      empProjectCount[pc.employeeId] = pc._count;
    }

    // ── Build skill name → id map ─────────────────────────
    const allSkills = await prisma.skill.findMany();
    const skillNameToId = new Map<string, string>();
    for (const s of allSkills) skillNameToId.set(s.name.toLowerCase(), s.id);

    // ── Score candidates per requirement ──────────────────
    const results = requirements.map((req) => {
      const skillId = req.skillId || skillNameToId.get(req.skillName.toLowerCase());
      if (!skillId) {
        return {
          skillName: req.skillName,
          roleName: req.roleName || req.skillName,
          minRating: req.minRating,
          candidates: [],
          warning: `Skill "${req.skillName}" not found in database`,
        };
      }

      const candidates = employees
        .map((emp) => {
          const empSkill = emp.skills.find((s: { skillId: string }) => s.skillId === skillId);
          const rating = empSkill ? empSkill.rating : 0;
          const ratingLabel = empSkill ? empSkill.ratingLabel : "";

          // Skip if below minimum rating
          if (rating < req.minRating && !["M", "W"].includes(ratingLabel)) return null;

          // 1. Skill score (0-100)
          const effectiveRating = ["M", "W"].includes(ratingLabel) ? 5 : Math.min(rating, 5);
          const skillScore = (effectiveRating / 5) * 100;

          // 2. Availability score (0-100): % of project days free
          const assignments = empAssignments[emp.id] || [];
          let busyDays = 0;
          for (const a of assignments) {
            const overlapStart = Math.max(start.getTime(), new Date(a.startDate).getTime());
            const overlapEnd = Math.min(end.getTime(), new Date(a.endDate).getTime());
            if (overlapEnd >= overlapStart) {
              busyDays += Math.ceil((overlapEnd - overlapStart) / (1000 * 60 * 60 * 24)) + 1;
            }
          }
          const freeDays = Math.max(0, projectDays - busyDays);
          const availabilityScore = (freeDays / projectDays) * 100;

          // 3. Workload score (0-100): fewer active projects = higher score
          const activeProjects = empProjectCount[emp.id] || 0;
          const workloadScore = Math.max(0, ((MAX_CONCURRENT_PROJECTS - activeProjects) / MAX_CONCURRENT_PROJECTS) * 100);

          // 4. Difficulty bonus (0-100)
          let difficultyScore = 50; // baseline
          if (difficulty === "hoch") {
            difficultyScore = effectiveRating >= 4 ? 100 : effectiveRating >= 3 ? 50 : 10;
          } else if (difficulty === "leicht") {
            // For easy projects, don't waste experts — prefer mid-range
            difficultyScore = effectiveRating <= 3 ? 80 : effectiveRating <= 4 ? 60 : 40;
          }

          // Weighted total
          const totalScore = totalWeight > 0
            ? Math.round(
                (skillScore * w.skill + availabilityScore * w.availability +
                 workloadScore * w.workload + difficultyScore * w.difficulty) / totalWeight
              )
            : 0;

          return {
            employeeId: emp.id,
            employeeName: emp.name,
            position: emp.position,
            rating,
            ratingLabel,
            totalScore,
            breakdown: {
              skill: Math.round(skillScore),
              availability: Math.round(availabilityScore),
              workload: Math.round(workloadScore),
              difficulty: Math.round(difficultyScore),
            },
            activeProjects,
            freeDays,
            projectDays,
          };
        })
        .filter(Boolean)
        .sort((a, b) => b!.totalScore - a!.totalScore);

      return {
        skillName: req.skillName,
        skillId,
        roleName: req.roleName || req.skillName,
        minRating: req.minRating,
        candidates,
      };
    });

    return NextResponse.json({ results, weights: w, period: { startDate, endDate, days: projectDays } });
  } catch (err) {
    console.error("[recommend] Error:", err);
    return NextResponse.json({ error: "Failed to compute recommendations" }, { status: 500 });
  }
}
