import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { applyStaffing } from "@/lib/staffingService";

// POST /api/staffing/[id]/apply → tulis komposisi tim ke Gantt sebagai Assignment.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await applyStaffing(prisma, id);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
