import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sortByStaffNameOrder } from "@/lib/staffOrder";

function parseStartDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function GET() {
  const employees = await prisma.employee.findMany({
    orderBy: { order: "asc" },
  });
  return NextResponse.json(sortByStaffNameOrder(employees));
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const employee = await prisma.employee.create({
    data: {
      name: body.name,
      position: body.position || "",
      startDate: parseStartDate(body.startDate),
      order: body.order ?? 0,
    },
  });
  return NextResponse.json(employee);
}
