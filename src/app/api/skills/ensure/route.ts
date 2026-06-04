import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { COLUMN_STRUCTURE } from "@/lib/matrix-utils";

// POST /api/skills/ensure
// Memastikan SEMUA skill yang dibutuhkan kolom matrix (COLUMN_STRUCTURE — sumber
// kebenaran di kode) ada di database, lalu mengembalikan seluruh skill.
//
// KENAPA: kolom matrix di-hardcode di kode, tapi mengisi rating butuh baris
// Skill yang cocok (foreign key). Tanpa endpoint ini, DB kosong / kurang lengkap
// = banyak sel "mati" (tidak bisa diisi). Dengan auto-provision ini, matrix
// selalu bisa dipakai di kondisi DB apa pun, tanpa seeding manual.
//
// Idempoten: hanya MEMBUAT skill yang belum ada (tidak menimpa yang sudah ada).
export async function POST() {
  // Skill kanonik dari definisi kolom matrix.
  const canonical: { name: string; category: string; difficulty: number; order: number }[] = [];
  let order = 0;
  for (const group of COLUMN_STRUCTURE) {
    for (const col of group.cols) {
      canonical.push({
        name: col.skillName,
        category: group.group,
        difficulty: col.schwierigkeit.length, // "***" → 3
        order: order++,
      });
    }
  }

  const existing = await prisma.skill.findMany({ select: { name: true } });
  const existingNames = new Set(existing.map((s) => s.name));
  const missing = canonical.filter((s) => !existingNames.has(s.name));

  if (missing.length > 0) {
    // Loop create (aman di SQLite) — hanya yang belum ada.
    await prisma.$transaction(missing.map((s) => prisma.skill.create({ data: s })));
  }

  const all = await prisma.skill.findMany({ orderBy: { order: "asc" } });
  return NextResponse.json(all);
}
