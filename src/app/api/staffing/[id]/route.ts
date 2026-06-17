import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { proposeStaffing } from "@/lib/staffingService";

const memberInclude = {
  members: { orderBy: { order: "asc" as const }, include: { employee: true } },
} as const;

// GET /api/staffing/[id] → staffing + proposal.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const staffing = await prisma.projectStaffing.findUnique({ where: { id }, include: memberInclude });
  if (!staffing) return NextResponse.json({ error: "Staffing tidak ditemukan." }, { status: 404 });
  const proposal = await proposeStaffing(prisma, id);
  return NextResponse.json({ staffing, proposal });
}

// PUT /api/staffing/[id] → ganti daftar member dan/atau status.
// body: { members?: StaffingMemberInput[], status?: "DRAFT" | "APPLIED" }
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();

  const staffing = await prisma.projectStaffing.findUnique({ where: { id } });
  if (!staffing) return NextResponse.json({ error: "Staffing tidak ditemukan." }, { status: 404 });

  if (Array.isArray(body.members)) {
    type MemberBody = {
      employeeId: string;
      roleName?: string;
      specialistType?: string;
      allocatedColumns?: number;
      isCoordinator?: boolean;
      order?: number;
    };
    const members = body.members as MemberBody[];
    await prisma.$transaction(async (tx) => {
      // Hapus member lama + bar yang dihasilkannya (hindari bar yatim di Gantt).
      const old = await tx.staffingMember.findMany({ where: { staffingId: id }, select: { id: true } });
      const oldIds = old.map((m) => m.id);
      if (oldIds.length) await tx.assignment.deleteMany({ where: { staffingMemberId: { in: oldIds } } });
      await tx.staffingMember.deleteMany({ where: { staffingId: id } });
      for (let i = 0; i < members.length; i++) {
        const m = members[i];
        await tx.staffingMember.create({
          data: {
            staffingId: id,
            employeeId: m.employeeId,
            roleName: m.roleName ?? "SPECIALIST",
            specialistType: m.specialistType ?? "",
            allocatedColumns: Math.max(0, Math.floor(m.allocatedColumns ?? 0)),
            isCoordinator: !!m.isCoordinator,
            order: m.order ?? i,
          },
        });
      }
      // Edit komposisi → kembali ke DRAFT (perlu apply ulang).
      await tx.projectStaffing.update({ where: { id }, data: { status: "DRAFT" } });
    });
  }

  if (typeof body.status === "string") {
    await prisma.projectStaffing.update({ where: { id }, data: { status: body.status } });
  }

  const updated = await prisma.projectStaffing.findUnique({ where: { id }, include: memberInclude });
  const proposal = await proposeStaffing(prisma, id);
  return NextResponse.json({ staffing: updated, proposal });
}

// DELETE /api/staffing/[id] → hapus staffing (member & bar ikut terhapus/SetNull).
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await prisma.projectStaffing.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
