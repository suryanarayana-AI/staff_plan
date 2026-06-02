/**
 * POST /api/auftraege/bulk
 *   → Simpan banyak hasil extract dalam satu transaksi atomic, dengan:
 *      - dedup auftragNr+docType dalam satu batch (last-wins + peringatan)
 *      - skip baris Auftrag yang langsung digantikan PI (nomor projektId sama
 *        dalam batch yang sama)
 *      - tolak item tanpa auftragNr
 *      - retry pada SQLITE_BUSY
 *      - auto-DELETE baris Auftrag (status=AUFTRAG) yang projektId-nya muncul
 *        sebagai PI di batch ini (fitur arsip dihapus; samakan dengan webapp)
 *      - laporan jujur: created / updated / deleted / skipped / warnings
 *
 * Body: { items: [{ filename, data: { auftragNr, projektId, docType, ... } }] }
 */

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter, getCurrentUser } from "@/lib/authz";
import { publish } from "@/lib/eventBus";

export const runtime = "nodejs";

type Item = { filename?: string; data: Record<string, unknown> };

function s(v: unknown, dflt = ""): string {
  return typeof v === "string" ? v : dflt;
}
function n(v: unknown, dflt = 0): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) return Number(v);
  return dflt;
}
function hasNr(no: string): boolean {
  const t = no.trim();
  return t !== "" && t !== "-";
}

// ── Pembagian parser-controlled vs user-curated (samakan webapp bulk route) ──
//
// parserFields = field yang BENAR-BENAR diekstrak parser PDF → boleh DI-TIMPA
// saat re-extract (upsert). userFields = field yang sering diisi/diedit MANUAL
// user (specialist, overtime, hotlink, catatan, koordinator, warna) → hanya
// di-set saat CREATE, PRESERVED saat upsert supaya tidak ter-wipe oleh re-parse
// (parser tidak mengekstrak field ini).

const PARSER_STR_FIELDS = [
  "projektId", "projektort", "projektname", "adresse",
  "bereichsleitung", "projektleitung",
  "prioritaet", "projekttyp", "schwierigkeitsgrad",
  "messverfahren", "cadSystem", "format", "lod",
  "titelblat",
] as const;

const PARSER_NUM_FIELDS = [
  "budgetBL", "budgetPL", "budgetDS", "budgetMMU", "budget3D", "budget2D",
  "hoursTotal", "collum",
] as const;

const PARSER_DATE_FIELDS = [
  "aufnahmeVon", "aufnahmeBis",
  "datenToAsia", "datenFromAsia", "datenabgabe",
] as const;

/** Field hasil parser PDF — DI-TIMPA saat update (upsert). */
function parserFields(d: Record<string, unknown>, filename: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    sourceFilename: filename || null,
    docType: s(d.docType, "auftrag"),
    video: Boolean(d.video),
  };
  for (const f of PARSER_STR_FIELDS) out[f] = s(d[f]);
  for (const f of PARSER_NUM_FIELDS) out[f] = n(d[f]);
  // hoursTotal fallback ke budget3D (kompat dengan POST lama).
  if (!d.hoursTotal && d.budget3D) out.hoursTotal = n(d.budget3D);
  for (const f of PARSER_DATE_FIELDS) {
    const v = d[f];
    if (v) {
      const dt = v instanceof Date ? v : new Date(v as string);
      if (!isNaN(dt.getTime())) out[f] = dt;
    }
  }
  return out;
}

/** Field user-curated — hanya di-set saat CREATE; PRESERVED saat upsert.
 *  Termasuk semua field yang diisi user di modal extract tapi tidak diekstrak
 *  parser: specialist, overtime/overdate, hotlink, time needed, kelebihan,
 *  post script, highlight, tanggal mulai, koordinator, ket, warna. */
function initialUserFields(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    coordinator: s(d.coordinator),
    coordinatorManual: s(d.coordinatorManual),
    ket: s(d.ket),
    bemerkungen: s(d.bemerkungen),
    hotlink: s(d.hotlink),
    overtimeNote: s(d.overtimeNote),
    overdateNote: s(d.overdateNote),
    postScript: s(d.postScript),
    highlightInfo: s(d.highlightInfo),
    timeNeeded: n(d.timeNeeded),
    kelebihan: n(d.kelebihan),
    specialistAtap: s(d.specialistAtap),
    specialistFenster: s(d.specialistFenster),
    specialistUmgebung: s(d.specialistUmgebung),
    specialistTangga: s(d.specialistTangga),
    specialistStahl: s(d.specialistStahl),
    specialistPipa: s(d.specialistPipa),
    specialistLantai: s(d.specialistLantai),
    rowColor: typeof d.rowColor === "string" ? d.rowColor : null,
  };
  // tanggalMulai (date) — set kalau ada & valid.
  if (d.tanggalMulai) {
    const dt = d.tanggalMulai instanceof Date ? d.tanggalMulai : new Date(d.tanggalMulai as string);
    if (!isNaN(dt.getTime())) out.tanggalMulai = dt;
  }
  return out;
}

type SkippedItem = { filename: string; auftragNr: string; reason: string };

/** Jalankan transaksi dengan retry saat SQLite sibuk. `build` HARUS membuat
 *  ulang PrismaPromise tiap percobaan. */
async function runTxnWithRetry(
  build: () => Prisma.PrismaPromise<unknown>[],
  tries = 5
): Promise<unknown[]> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await prisma.$transaction(build());
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      if (/SQLITE_BUSY|database is locked|table is locked|locked/i.test(msg) && i < tries - 1) {
        await new Promise((r) => setTimeout(r, 60 * (i + 1)));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

const STATUS_LABEL_ID: Record<string, string> = {
  AUFTRAG: "Auftrag",
  PROJECT_INFO: "Project Info",
  READY: "Ready",
  ON_PROCESS: "On Process",
  NILAI_STAFF: "Nilai Staff",
  SELESAI: "Selesai",
};

export async function POST(req: NextRequest) {
  const guard = await requireWriter();
  if (guard) return guard;

  let body: { items?: Item[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Body JSON tidak valid" }, { status: 400 });
  }
  if (!Array.isArray(body.items)) {
    return NextResponse.json({ ok: false, error: "Field 'items' harus array" }, { status: 400 });
  }

  const skipped: SkippedItem[] = [];
  const warnings: string[] = [];

  // projektId milik PI valid di batch — dipakai untuk: (a) skip Auftrag sebatch
  // yang akan langsung digantikan PI, (b) auto-delete Auftrag existing.
  const piProjektIds = new Set(
    body.items
      .filter((it) => s(it.data?.docType, "auftrag") === "project_info")
      .map((it) => s(it.data?.projektId))
      .filter((p) => p && p.trim() !== "")
  );

  // ── Normalisasi & validasi ─────────────────────────────────────────────────
  type Kept = { it: Item; d: Record<string, unknown>; docType: string; auftragNr: string; projektId: string };
  const keptMap = new Map<string, Kept>(); // key: auftragNr|docType (last-wins)

  for (const it of body.items) {
    const d = it.data ?? {};
    const docType = s(d.docType, "auftrag");
    const auftragNr = s(d.auftragNr);
    const projektId = s(d.projektId);

    if (!hasNr(auftragNr)) {
      skipped.push({
        filename: it.filename ?? "",
        auftragNr,
        reason: "Nomor Auftrag kosong / gagal di-parse — tidak disimpan",
      });
      continue;
    }
    // Auftrag yang langsung digantikan PI sebatch → tidak perlu disimpan.
    if (docType === "auftrag" && projektId && piProjektIds.has(projektId)) {
      skipped.push({
        filename: it.filename ?? "",
        auftragNr,
        reason: "Auftrag dilewati — Project Info untuk projektId ini ada di batch yang sama (Auftrag otomatis digantikan)",
      });
      continue;
    }
    const key = `${auftragNr}|${docType}`;
    if (keptMap.has(key)) {
      const prev = keptMap.get(key)!;
      warnings.push(
        `Auftrag ${auftragNr} (${docType === "project_info" ? "Project Info" : "Auftrag"}) muncul di beberapa file dalam satu upload: "${prev.it.filename ?? "?"}" dan "${it.filename ?? "?"}" — hanya file terakhir yang disimpan.`
      );
    }
    keptMap.set(key, { it, d, docType, auftragNr, projektId });
  }

  const kept = [...keptMap.values()];

  // ── Pre-fetch existing untuk decide CREATE vs UPDATE ─────────────────────
  const existing = kept.length
    ? await prisma.auftrag.findMany({
        where: { auftragNr: { in: kept.map((k) => k.auftragNr) } },
        select: { id: true, auftragNr: true, docType: true, status: true, projektname: true },
      })
    : [];
  const existingByNr = new Map(existing.map((e) => [e.auftragNr, e]));

  // ── Inheritance lookup: PI baru mewarisi rowColor + coordinator dari
  //    sibling (Auftrag) dengan projektId sama. Capture SEBELUM auto-delete.
  //    Port dari logic POST single-item /api/auftraege.
  const piProjektIdsForCreate = new Set(
    kept
      .filter((k) => k.docType === "project_info" && !existingByNr.has(k.auftragNr) && k.projektId)
      .map((k) => k.projektId)
  );
  const inheritMap = new Map<string, { rowColor: string | null; coordinator: string }>();
  if (piProjektIdsForCreate.size > 0) {
    const siblings = await prisma.auftrag.findMany({
      where: { projektId: { in: [...piProjektIdsForCreate] } },
      orderBy: { createdAt: "asc" },
      select: { projektId: true, rowColor: true, coordinator: true },
    });
    for (const s of siblings) {
      const pid = s.projektId;
      const cur = inheritMap.get(pid);
      // Pilih nilai pertama yang non-empty (FIFO by createdAt).
      const nextColor = cur?.rowColor || s.rowColor || null;
      const nextCoord = (cur?.coordinator && cur.coordinator !== "")
        ? cur.coordinator
        : (s.coordinator && s.coordinator !== "" ? s.coordinator : "");
      inheritMap.set(pid, { rowColor: nextColor, coordinator: nextCoord });
    }
  }

  // ── Susun rencana (no side effects, agar bisa di-rebuild saat retry) ─────
  type Plan =
    | { kind: "update"; id: string; data: Record<string, unknown> }
    | { kind: "create"; data: Record<string, unknown> };
  const plan: Plan[] = [];
  type UpdInfo = { auftragNr: string; name: string; status: string };
  const updatedDetails: UpdInfo[] = [];

  for (const k of kept) {
    const pf = parserFields(k.d, k.it.filename ?? "");
    const hit = existingByNr.get(k.auftragNr);

    if (hit) {
      // Transisi status: kalau extract PROJECT_INFO mengenai baris yang masih
      // di status AUFTRAG, PROMOTE baris itu ke PROJECT_INFO. Inilah padanan
      // perilaku webapp "Auftrag dihapus + PI mewarisi info Auftrag" dalam model
      // satu-baris staff_plan: baris pindah dari tab Auftrag ke Project Info,
      // field parser di-refresh dari PDF PI, field user (warna, koordinator,
      // ket, specialist, dst.) PRESERVED dari Auftrag-nya.
      //
      // Hanya promote dari AUFTRAG — JANGAN downgrade baris yang sudah maju
      // (READY/ON_PROCESS/dst.) saat re-extract PI; pertahankan posisi workflow.
      const updateData: Record<string, unknown> = { ...pf };
      let newStatus = hit.status;
      if (k.docType === "project_info" && hit.status === "AUFTRAG") {
        updateData.status = "PROJECT_INFO";
        newStatus = "PROJECT_INFO";
      }
      plan.push({ kind: "update", id: hit.id, data: updateData });
      updatedDetails.push({
        auftragNr: k.auftragNr,
        name: (pf.projektname as string) || hit.projektname,
        status: newStatus,
      });
      continue;
    }

    const uf = initialUserFields(k.d);
    // Inheritance untuk PI baru: rowColor + coordinator dari sibling Auftrag
    // (kalau incoming kosong) supaya identitas project konsisten setelah
    // Auftrag-nya dihapus oleh auto-delete.
    if (k.docType === "project_info" && k.projektId) {
      const inh = inheritMap.get(k.projektId);
      if (inh) {
        if (!uf.rowColor && inh.rowColor) uf.rowColor = inh.rowColor;
        if ((!uf.coordinator || uf.coordinator === "") && inh.coordinator) {
          uf.coordinator = inh.coordinator;
        }
      }
    }
    plan.push({
      kind: "create",
      data: {
        ...pf,
        ...uf,
        auftragNr: k.auftragNr,
        status: s(k.d.status, k.docType === "project_info" ? "PROJECT_INFO" : "AUFTRAG"),
      },
    });
  }

  const createdCount = plan.filter((p) => p.kind === "create").length;
  const updatedCount = plan.filter((p) => p.kind === "update").length;

  const buildOps = (): Prisma.PrismaPromise<unknown>[] => {
    const ops: Prisma.PrismaPromise<unknown>[] = plan.map((p) =>
      p.kind === "update"
        ? prisma.auftrag.update({ where: { id: p.id }, data: p.data as Prisma.AuftragUpdateInput })
        : prisma.auftrag.create({ data: p.data as Prisma.AuftragCreateInput })
    );
    // Auto-delete Auftrag (status=AUFTRAG) untuk projektId yang baru PI-nya
    // disimpan — di dalam transaksi sama → atomic.
    if (piProjektIds.size > 0) {
      ops.push(
        prisma.auftrag.deleteMany({
          where: {
            status: "AUFTRAG",
            projektId: { in: [...piProjektIds] },
          },
        })
      );
    }
    return ops;
  };

  let deleted = 0;
  // savedRows: untuk SEMUA baris yang berhasil ditulis (create + update) —
  // dipakai client untuk store-auftrag-pdf per file. Mapping by auftragNr.
  const savedRows: { id: string; auftragNr: string; kind: "create" | "update" }[] = [];
  try {
    const results = await runTxnWithRetry(buildOps);
    if (piProjektIds.size > 0) {
      const last = results[results.length - 1] as { count?: number } | undefined;
      deleted = last?.count ?? 0;
    }
    plan.forEach((p, i) => {
      const row = results[i] as { id?: string; auftragNr?: string } | undefined;
      const id = p.kind === "update" ? p.id : row?.id;
      const auftragNr = row?.auftragNr ?? kept[i].auftragNr;
      if (id && auftragNr) savedRows.push({ id, auftragNr, kind: p.kind });
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: `Gagal menyimpan ke database: ${(e as Error).message}`,
        skipped,
        warnings,
      },
      { status: 500 }
    );
  }

  // Peringatan: kalau update menyentuh baris di status lanjut, beri tahu user
  // ke mana datanya pergi.
  const updatedElsewhere = updatedDetails.filter((u) => u.status !== "AUFTRAG" && u.status !== "PROJECT_INFO");
  for (const u of updatedElsewhere) {
    warnings.push(
      `Auftrag ${u.auftragNr} menimpa data yang sudah ada di sheet ${STATUS_LABEL_ID[u.status] ?? u.status} (bukan baris baru).`
    );
  }

  // Publish event realtime untuk user lain — payload ringkas, biar toast
  // tampilkan "X import N auftrag baru".
  const me = await getCurrentUser();
  publish(
    "auftrag.bulk",
    { created: createdCount, updated: updatedCount, deleted },
    me?.name,
  );

  return NextResponse.json({
    ok: true,
    count: createdCount + updatedCount,
    created: createdCount,
    updated: updatedCount,
    deleted,
    skipped,
    warnings,
    savedRows, // [{ id, auftragNr, kind }] — dipakai client untuk store-auftrag-pdf
  });
}
