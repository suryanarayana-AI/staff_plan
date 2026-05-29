// One-shot migration: rename status enum values to match webapp convention.
// staff_plan → webapp:
//   NEW         → AUFTRAG
//   IN_PROGRESS → ON_PROCESS
//   COMPLETED   → SELESAI
//   INACTIVE    → AUFTRAG_INACTIVE
// (PROJECT_INFO, READY, NILAI_STAFF, LINKED unchanged.)

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const MAP: Record<string, string> = {
  NEW: "AUFTRAG",
  IN_PROGRESS: "ON_PROCESS",
  COMPLETED: "SELESAI",
  INACTIVE: "AUFTRAG_INACTIVE",
  // LINKED adalah staff_plan-specific untuk "auftrag yang sudah ditautkan ke
  // Project" — semantik sama dengan webapp AUFTRAG_INACTIVE (PI sudah ada,
  // auftrag arsip otomatis).
  LINKED: "AUFTRAG_INACTIVE",
};

async function main() {
  const all = await prisma.auftrag.findMany({ select: { id: true, status: true } });
  let updated = 0;
  for (const a of all) {
    const newStatus = MAP[a.status];
    if (newStatus) {
      await prisma.auftrag.update({ where: { id: a.id }, data: { status: newStatus } });
      console.log(`  ${a.id}: ${a.status} → ${newStatus}`);
      updated++;
    }
  }
  console.log(`\nDone. ${updated} record(s) updated.`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
