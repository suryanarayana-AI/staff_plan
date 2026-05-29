/**
 * POST /api/coordinator { hours? } → { coordinator: string }
 *
 * Lookup koordinator yang disarankan untuk Auftrag dengan total jam tertentu.
 * Dipakai tombol "Lookup" di ExtractModal — populate field Koordinator dengan
 * kandidat default supaya user tinggal pilih/edit.
 *
 * Logika lookup (versi staff_plan, tanpa Python API atau policy table):
 *   1. Ambil semua Employee dengan position mengandung "koordinator"
 *      (case-insensitive, toleran ejaan "coordinator").
 *   2. Urut by careerLevel desc (yang paling senior dulu), lalu nama.
 *   3. Return nama mereka comma-separated.
 *
 * `hours` saat ini diterima tapi DITERAPKAN secara minimal (untuk kompatibilitas
 * UI webapp); kalau perlu policy by-hours yang nyata, perlu tambah tabel
 * CoordinatorPolicy. Itu di luar scope port saat ini.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/authz";

export const runtime = "nodejs";

function isKoordinator(position: string | null | undefined): boolean {
  return /koordinator|coordinator/i.test(position ?? "");
}

export async function POST(req: NextRequest) {
  const guard = await requireWriter();
  if (guard) return guard;

  // Body opsional — kalau tidak ada / invalid, tetap return daftar koordinator.
  try {
    await req.json();
  } catch {
    /* body kosong → OK */
  }

  const koordinators = await prisma.employee.findMany({
    where: { status: "ACTIVE" },
    orderBy: [{ careerLevel: "desc" }, { name: "asc" }],
    select: { name: true, position: true },
  });

  const names = koordinators
    .filter((e) => isKoordinator(e.position))
    .map((e) => e.name);

  return NextResponse.json({
    coordinator: names.join(", "),
  });
}
