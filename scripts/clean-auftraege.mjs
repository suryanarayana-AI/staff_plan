/**
 * clean-auftraege.mjs — Bersihkan SEMUA data Aufträge ke slate kosong.
 *
 * Yang dihapus:
 *   1. SEMUA baris tabel `Auftrag` (data extract/order).
 *   2. SEMUA file PDF di public/uploads/auftraege/ (lampiran yatim/orphan).
 *
 * Yang TIDAK disentuh: tabel lain (User/login, Employee, Skill, Project planning,
 * Specs, dll) — supaya akun & data perencanaan tetap aman.
 *
 * Pakai:  node scripts/clean-auftraege.mjs        (hapus DB rows + file PDF)
 *         node scripts/clean-auftraege.mjs --db   (hanya DB rows)
 *         node scripts/clean-auftraege.mjs --files(hanya file PDF)
 *
 * Hentikan dev server dulu sebelum menjalankan (hindari lock SQLite).
 */

import { PrismaClient } from "@prisma/client";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";

const arg = process.argv[2];
const doDb = !arg || arg === "--db";
const doFiles = !arg || arg === "--files";

const prisma = new PrismaClient();

try {
  if (doDb) {
    const r = await prisma.auftrag.deleteMany({});
    console.log(`✓ DB: ${r.count} baris Auftrag dihapus.`);
  }

  if (doFiles) {
    const dir = path.join(process.cwd(), "public", "uploads", "auftraege");
    let count = 0;
    try {
      const files = await readdir(dir);
      for (const f of files) {
        if (f.toLowerCase().endsWith(".pdf")) {
          await rm(path.join(dir, f));
          count++;
        }
      }
    } catch (e) {
      if (e?.code !== "ENOENT") throw e;
    }
    console.log(`✓ Files: ${count} PDF di public/uploads/auftraege/ dihapus.`);
  }

  console.log("Selesai — Aufträge bersih.");
} finally {
  await prisma.$disconnect();
}
