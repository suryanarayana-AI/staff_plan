import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function norm(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function getSkillGroup(skill: unknown): string {
  const s = skill as {
    group?: string | null;
    category?: string | null;
    categoryName?: string | null;
    groupName?: string | null;
  } | null;

  return (
    s?.group ??
    s?.category ??
    s?.categoryName ??
    s?.groupName ??
    ""
  );
}

function getSkillName(skill: unknown): string {
  const s = skill as {
    name?: string | null;
    label?: string | null;
    title?: string | null;
  } | null;

  return s?.name ?? s?.label ?? s?.title ?? "";
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const skillId = searchParams.get("skillId")?.trim();
  const skillQuery = norm(searchParams.get("skill"));
  const pointRaw = searchParams.get("point");
  const point = Number(pointRaw);
  const yearRaw = Number(searchParams.get("year"));
  const year = Number.isInteger(yearRaw) && yearRaw >= 2000 && yearRaw <= 2100
    ? yearRaw
    : new Date().getFullYear();

  if (!skillId && !skillQuery) {
    return NextResponse.json(
      { error: "Specialist wajib dipilih." },
      { status: 400 },
    );
  }

  if (!Number.isFinite(point) || point < 1 || point > 5) {
    return NextResponse.json(
      { error: "Point wajib angka 1 sampai 5." },
      { status: 400 },
    );
  }

  const ratings = await prisma.employeeSkill.findMany({
    where: {
      year,
      rating: point,
      ...(skillId ? { skillId } : {}),
      employee: {
        status: "ACTIVE",
      },
    },
    include: {
      employee: true,
      skill: true,
    },
    orderBy: [
      {
        employee: {
          order: "asc",
        },
      },
      {
        employee: {
          name: "asc",
        },
      },
      {
        skill: {
          name: "asc",
        },
      },
    ],
  });

  const matched = skillId ? ratings : ratings.filter((row) => {
    const skillNameRaw = getSkillName(row.skill);
    const skillGroupRaw = getSkillGroup(row.skill);

    const skillName = norm(skillNameRaw);
    const skillGroup = norm(skillGroupRaw);
    const skillFullName = norm(`${skillGroupRaw} ${skillNameRaw}`);
    const skillDisplayName = norm(`${skillGroupRaw} – ${skillNameRaw}`);

    return (
      skillName.includes(skillQuery) ||
      skillGroup.includes(skillQuery) ||
      skillFullName.includes(skillQuery) ||
      skillDisplayName.includes(skillQuery) ||
      skillQuery.includes(skillName)
    );
  });

  const results = matched.map((row) => {
    const skillName = getSkillName(row.skill);
    const skillGroup = getSkillGroup(row.skill);

    return {
      employeeId: row.employeeId,
      employeeName: row.employee?.name ?? "-",
      position: row.employee?.position ?? "",
      skillId: row.skillId,
      skillName: skillName || "-",
      skillGroup,
      year: row.year,
      rating: row.rating,
      ratingLabel: row.ratingLabel ?? "",
    };
  });

  return NextResponse.json({
    skillId,
    skill: searchParams.get("skill"),
    point,
    count: results.length,
    results,
  });
}
