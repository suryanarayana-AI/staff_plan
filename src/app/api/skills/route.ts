import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const skills = await prisma.skill.findMany({ orderBy: { order: "asc" } });
  return NextResponse.json(skills);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const skill = await prisma.skill.create({
    data: {
      name: body.name,
      category: body.category || "",
      description: body.description || "",
      order: body.order ?? 0,
    },
  });
  return NextResponse.json(skill);
}
