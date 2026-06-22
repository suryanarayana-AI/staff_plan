/**
 * POST /api/auftraege/bulk
 *   → Simpan banyak hasil extract dalam satu transaksi atomic, dengan:
 *      - dedup auftragNr+docType dalam satu batch (last-wins + peringatan)
 *      - skip baris Auftrag yang langsung digantikan PI (nomor projektNo sama
 *        dalam batch yang sama)
 *      - tolak item tanpa auftragNr
 *      - retry pada SQLITE_BUSY
 *      - auto-DELETE baris Auftrag (status=AUFTRAG) yang projektNo-nya muncul
 *        sebagai PI di batch ini (fitur arsip dihapus; samakan dengan webapp)
 *      - laporan jujur: created / updated / deleted / skipped / warnings
 *
 * Body: { items: [{ filename, data: { auftragNr, projektNo, docType, ... } }] }
 */

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter, getCurrentUser } from "@/lib/authz";
import { publish } from "@/lib/eventBus";
import { AUFTRAG_COLUMNS, PROJECT_INFO_COLUMNS } from "@/lib/auftragColumns";
import { isProjectVideoIdentity, isSameProjectName, normalizeProjectName } from "@/lib/auftragFormat";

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
function b(v: unknown, dflt = false): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    if (["1", "true", "yes", "ya", "y"].includes(t)) return true;
    if (["0", "false", "no", "tidak", "n", ""].includes(t)) return false;
  }
  return dflt;
}
function has(d: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(d, key);
}
function hasNr(no: string): boolean {
  const t = no.trim();
  return t !== "" && t !== "-";
}

function normalizeDocType(v: unknown): "auftrag" | "project_info" {
  return v === "project_info" ? "project_info" : "auftrag";
}

function isVideoFormatValue(value: unknown): boolean {
  return String(value ?? "").trim().toLowerCase() === "video";
}

function applyVideoRowColor(data: Record<string, unknown>): Record<string, unknown> {
  if (isVideoFormatValue(data.format) || b(data.video)) {
    return {
      ...data,
      rowColor: "red",
    };
  }

  return data;
}

function parseDateValue(v: unknown): Date | null | undefined {
  if (v === null) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  if (!v) return undefined;
  const dt = v instanceof Date ? v : new Date(v as string);
  return isNaN(dt.getTime()) ? undefined : dt;
}
function confidenceJson(d: Record<string, unknown>): string | undefined {
  if (typeof d.confidenceJson === "string") return d.confidenceJson;
  if (d.confidence && typeof d.confidence === "object") {
    try {
      return JSON.stringify(d.confidence);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

// ── Pembagian parser-controlled vs user-curated (samakan webapp bulk route) ──
//
// parserFields = field yang BENAR-BENAR diekstrak parser PDF → boleh DI-TIMPA
// saat re-extract (upsert). userFields = field yang sering diisi/diedit MANUAL
// user (specialist, overtime, hotlink, catatan, koordinator, warna) → hanya
// di-set saat CREATE, PRESERVED saat upsert supaya tidak ter-wipe oleh re-parse
// (parser tidak mengekstrak field ini).

const PARSER_STR_FIELDS = [
  "projektNo", "projektort", "projektname", "adresse",
  "bereichsleitung",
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
const EXTRACT_FIELD_TYPES = new Map(
  [...AUFTRAG_COLUMNS, ...PROJECT_INFO_COLUMNS].map((c) => [
    String(c.key),
    c.type ?? "text",
  ]),
);

function extractModalFields(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const [key, type] of EXTRACT_FIELD_TYPES) {
    if (key === "auftragNr" || key === "selisihMulai" || !has(d, key)) continue;

    if (type === "number") {
      out[key] = n(d[key]);
    } else if (type === "date") {
      const dt = parseDateValue(d[key]);
      if (dt !== undefined) out[key] = dt;
    } else if (type === "boolean") {
      out[key] = b(d[key]);
    } else {
      out[key] = s(d[key]);
    }
  }

  if (has(d, "rowColor")) {
    out.rowColor = typeof d.rowColor === "string" && d.rowColor.trim() !== ""
      ? d.rowColor
      : null;
  }

  return out;
}

function parserFields(d: Record<string, unknown>, filename: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    sourceFilename: filename || null,
    docType: normalizeDocType(d.docType),
    video: b(d.video),
  };

  if (typeof d.rowColor === "string" && d.rowColor.trim() !== "") {
    out.rowColor = d.rowColor;
  }

  for (const f of PARSER_STR_FIELDS) out[f] = s(d[f]);
  for (const f of PARSER_NUM_FIELDS) out[f] = n(d[f]);
  // hoursTotal fallback ke budget3D (kompat dengan POST lama).
  if (!d.hoursTotal && d.budget3D) out.hoursTotal = n(d.budget3D);
  for (const f of PARSER_DATE_FIELDS) {
    const dt = parseDateValue(d[f]);
    if (dt instanceof Date) out[f] = dt;
  }
  const cj = confidenceJson(d);
  if (cj !== undefined) out.confidenceJson = cj;

  return applyVideoRowColor(out);
}

/** Field user-curated — hanya di-set saat CREATE; PRESERVED saat upsert.
 *  Termasuk semua field yang diisi user di modal extract tapi tidak diekstrak
 *  parser: specialist, overtime/overdate, hotlink, time needed, kelebihan,
 *  post script, highlight, tanggal mulai, koordinator, ket, warna. */
function initialUserFields(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...extractModalFields(d),
    coordinator: s(d.coordinator),
    coordinatorManual: s(d.coordinatorManual),
    ket: s(d.ket),
    bemerkungen: s(d.bemerkungen),
    hotlink: s(d.hotlink),
    overtimeNote: s(d.overtimeNote),
    postScript: s(d.postScript),
    highlightInfo: s(d.highlightInfo),
    timeNeeded: n(d.timeNeeded),
    kelebihan: n(d.kelebihan),
    spareRegister:
      has(d, "spareRegister") && d.spareRegister !== "" && d.spareRegister !== null
        ? n(d.spareRegister)
        : null,
    specialistAtap: s(d.specialistAtap),
    specialistFenster: s(d.specialistFenster),
    specialistUmgebung: s(d.specialistUmgebung),
    specialistTangga: s(d.specialistTangga),
    specialistStahl: s(d.specialistStahl),
    specialistPipa: s(d.specialistPipa),
    specialistLantai: s(d.specialistLantai),
    rowColor:
    isVideoFormatValue(d.format) || b(d.video)
      ? "red"
      : typeof d.rowColor === "string"
        ? d.rowColor
        : null,
  };
  // tanggalMulai (date) — set kalau ada & valid.
  if (d.tanggalMulai) {
    const dt = parseDateValue(d.tanggalMulai);
    if (dt instanceof Date) out.tanggalMulai = dt;
  }

  // overdateNote sekarang dipakai sebagai tanggal, bukan text manual.
  if (d.overdateNote) {
    const dt = parseDateValue(d.overdateNote);
    if (dt instanceof Date) out.overdateNote = dt;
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

const PROTECTED_AUFTRAG_STATUSES = new Set([
  "PROJECT_INFO",
  "READY",
  "ON_PROCESS",
  "NILAI_STAFF",
  "SELESAI",
]);

function statusLabel(status: string): string {
  return STATUS_LABEL_ID[status] ?? status;
}

function isProtectedExistingAuftrag(docType: string, status: string): boolean {
  return docType === "auftrag" && PROTECTED_AUFTRAG_STATUSES.has(status);
}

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

  // projektNo milik PI valid di batch — dipakai untuk: (a) skip Auftrag sebatch
  // yang akan langsung digantikan PI, (b) auto-delete Auftrag existing.
  const piprojektNos = new Set(
    body.items
      .filter((it) =>
        s(it.data?.docType, "auftrag") === "project_info" &&
        !isProjectVideoIdentity("project_info", s(it.data?.format), b(it.data?.video))
      )
      .map((it) => s(it.data?.projektNo))
      .filter((p) => p && p.trim() !== "")
  );
  const piVideoIdentities = new Set(
    body.items
      .filter((it) =>
        s(it.data?.docType, "auftrag") === "project_info" &&
        isProjectVideoIdentity(s(it.data?.docType, "auftrag"), s(it.data?.format), b(it.data?.video))
      )
      .map((it) => `${s(it.data?.auftragNr)}|${normalizeProjectName(s(it.data?.projektname))}`)
      .filter((key) => !key.endsWith("|"))
  );

  // ── Normalisasi & validasi ─────────────────────────────────────────────────
  type Kept = { it: Item; d: Record<string, unknown>; docType: string; auftragNr: string; projektNo: string };
  const keptMap = new Map<string, Kept>(); // key: auftragNr|docType (last-wins)

  for (const it of body.items) {
    const d = it.data ?? {};
    const docType = s(d.docType, "auftrag");
    const auftragNr = s(d.auftragNr);
    const projektNo = s(d.projektNo);
    const projectNameKey = normalizeProjectName(s(d.projektname));
    const isProjectVideo = isProjectVideoIdentity(docType, s(d.format), b(d.video));

    if (!hasNr(auftragNr)) {
      skipped.push({
        filename: it.filename ?? "",
        auftragNr,
        reason: "Nomor Auftrag kosong / gagal di-parse — tidak disimpan",
      });
      continue;
    }
    // Auftrag yang langsung digantikan PI sebatch → tidak perlu disimpan.
    if (
      docType === "auftrag" &&
      (
        (projektNo && piprojektNos.has(projektNo)) ||
        (projectNameKey && piVideoIdentities.has(`${auftragNr}|${projectNameKey}`))
      )
    ) {
      skipped.push({
        filename: it.filename ?? "",
        auftragNr,
        reason: "Auftrag dilewati — Project Info untuk projektNo ini ada di batch yang sama (Auftrag otomatis digantikan)",
      });
      continue;
    }
    const key = isProjectVideo
      ? `${auftragNr}|${docType}|${projectNameKey}`
      : `${auftragNr}|${docType}`;
    if (keptMap.has(key)) {
      const prev = keptMap.get(key)!;
      warnings.push(
        `Auftrag ${auftragNr}${projectNameKey ? ` - ${s(d.projektname)}` : ""} (${docType === "project_info" ? "Project Info" : "Auftrag"}) muncul di beberapa file dalam satu upload: "${prev.it.filename ?? "?"}" dan "${it.filename ?? "?"}" — hanya file terakhir yang disimpan.`
      );
    }
    keptMap.set(key, { it, d, docType, auftragNr, projektNo });
  }

  const kept = [...keptMap.values()];

  const keptPiProjektNos = new Set(
    kept
      .filter((k) =>
        k.docType === "project_info" &&
        k.projektNo &&
        !isProjectVideoIdentity(k.docType, s(k.d.format), b(k.d.video))
      )
      .map((k) => k.projektNo)
  );

  // ── Pre-fetch existing untuk decide CREATE vs UPDATE ─────────────────────
  const existing = kept.length
    ? await prisma.auftrag.findMany({
        where: { auftragNr: { in: kept.map((k) => k.auftragNr) } },
        orderBy: { createdAt: "desc" },
        select: { id: true, auftragNr: true, docType: true, status: true, projektname: true, format: true, video: true },
      })
    : [];
  const existingByNr = new Map<string, typeof existing>();
  for (const e of existing) {
    const list = existingByNr.get(e.auftragNr) ?? [];
    list.push(e);
    existingByNr.set(e.auftragNr, list);
  }

  function findExistingHit(k: Kept): (typeof existing)[number] | undefined {
    const candidates = existingByNr.get(k.auftragNr) ?? [];
    if (isProjectVideoIdentity(k.docType, s(k.d.format), b(k.d.video))) {
      const projectName = s(k.d.projektname);
      return candidates.find((e) => isSameProjectName(e.projektname, projectName));
    }
    return candidates.find((e) => e.docType === k.docType) ?? candidates[0];
  }

  // ── Inheritance lookup: PI baru mewarisi rowColor + coordinator dari
  //    sibling (Auftrag) dengan projektNo sama. Capture SEBELUM auto-delete.
  //    Port dari logic POST single-item /api/auftraege.
  const piprojektNosForCreate = new Set(
    kept
      .filter((k) => k.docType === "project_info" && !findExistingHit(k) && k.projektNo)
      .map((k) => k.projektNo)
  );
  const inheritMap = new Map<string, { rowColor: string | null; coordinator: string }>();
  if (piprojektNosForCreate.size > 0) {
    const siblings = await prisma.auftrag.findMany({
      where: { projektNo: { in: [...piprojektNosForCreate] } },
      orderBy: { createdAt: "asc" },
      select: { projektNo: true, rowColor: true, coordinator: true },
    });
    for (const s of siblings) {
      const pid = s.projektNo;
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
    | { kind: "update"; id: string; auftragNr: string; filename: string; data: Record<string, unknown> }
    | { kind: "create"; auftragNr: string; filename: string; data: Record<string, unknown> };

  const plan: Plan[] = [];

  for (const k of kept) {
    const pf = parserFields(k.d, k.it.filename ?? "");
    const hit = findExistingHit(k);

    if (hit) {
      // Proteksi backend:
      // Jika upload sebagai Auftrag, tetapi nomor Auftrag sudah ada di proses lanjutan,
      // jangan update / overwrite data existing.
      if (isProtectedExistingAuftrag(k.docType, hit.status)) {
        skipped.push({
          filename: k.it.filename ?? "",
          auftragNr: k.auftragNr,
          reason: `Auftrag sudah ada (${statusLabel(hit.status)}) — data tidak ditimpa`,
        });
        continue;
      }

      // Transisi status: kalau extract PROJECT_INFO mengenai baris yang masih
      // di status AUFTRAG, promote baris itu ke PROJECT_INFO.
      // Jangan downgrade workflow yang sudah maju.
      const updateData: Record<string, unknown> = { ...pf, ...extractModalFields(k.d) };

      if (k.docType === "project_info" && hit.status === "AUFTRAG") {
        updateData.status = "PROJECT_INFO";
      }

      plan.push({
        kind: "update",
        id: hit.id,
        auftragNr: k.auftragNr,
        filename: k.it.filename ?? "",
        data: updateData,
      });

      continue;
    }

    const uf = initialUserFields(k.d);
    // Inheritance untuk PI baru: rowColor + coordinator dari sibling Auftrag
    // (kalau incoming kosong) supaya identitas project konsisten setelah
    // Auftrag-nya dihapus oleh auto-delete.
    if (k.docType === "project_info" && k.projektNo) {
      const inh = inheritMap.get(k.projektNo);
      if (inh) {
        if (!uf.rowColor && inh.rowColor) uf.rowColor = inh.rowColor;
        if ((!uf.coordinator || uf.coordinator === "") && inh.coordinator) {
          uf.coordinator = inh.coordinator;
        }
      }
    }
    
    if (isVideoFormatValue(k.d.format) || b(k.d.video)) {
      uf.rowColor = "red";
    }
    
    plan.push({
      kind: "create",
      auftragNr: k.auftragNr,
      filename: k.it.filename ?? "",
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
    // Auto-delete Auftrag (status=AUFTRAG) untuk projektNo yang baru PI-nya
    // disimpan — di dalam transaksi sama → atomic.
    if (keptPiProjektNos.size > 0) {
      ops.push(
        prisma.auftrag.deleteMany({
          where: {
            status: "AUFTRAG",
            projektNo: { in: [...keptPiProjektNos] },
          },
        })
      );
    }
    return ops;
  };

  let deleted = 0;
  // savedRows: untuk SEMUA baris yang berhasil ditulis (create + update).
  // Filename dipakai client supaya lampiran benar saat ada No yang sama.
  const savedRows: { id: string; auftragNr: string; filename: string; kind: "create" | "update" }[] = [];
  try {
    const results = await runTxnWithRetry(buildOps);
    if (keptPiProjektNos.size > 0) {
      const last = results[results.length - 1] as { count?: number } | undefined;
      deleted = last?.count ?? 0;
    }
    plan.forEach((p, i) => {
      const row = results[i] as { id?: string; auftragNr?: string } | undefined;
      const id = p.kind === "update" ? p.id : row?.id;
      const auftragNr = row?.auftragNr ?? p.auftragNr;

      if (id && auftragNr) {
        savedRows.push({ id, auftragNr, filename: p.filename, kind: p.kind });
      }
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
    savedRows, // [{ id, auftragNr, filename, kind }] — dipakai client untuk store-auftrag-pdf
  });
}
