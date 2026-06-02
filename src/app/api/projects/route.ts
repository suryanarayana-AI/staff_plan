import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncPlanningProjectsFromAuftraege } from "@/lib/auftragPlanningProjects";

export async function GET(req: NextRequest) {
  const source = req.nextUrl.searchParams.get("source");
  if (source === "planning") {
    const projects = await syncPlanningProjectsFromAuftraege(prisma);
    return NextResponse.json(projects);
  }

  const projects = await prisma.project.findMany({
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(projects);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const project = await prisma.project.create({
    data: {
      code: body.code,
      name: body.name,
      location: body.location || "",
      color: body.color || "#3B82F6",
    },
  });
  return NextResponse.json(project);
}
