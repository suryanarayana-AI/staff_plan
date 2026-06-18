import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { pickUniqueColor } from "@/lib/colors";
import { requireWriter, getCurrentUser } from "@/lib/authz";
import { publish } from "@/lib/eventBus";
import { isProjectVideoIdentity, isSameProjectName } from "@/lib/auftragFormat";

// Route ini mencerminkan state DB yang sering berubah (extract/hapus/pindah).
// Paksa dinamis supaya GET TIDAK pernah di-cache (Full Route/Data Cache) —
// mencegah daftar Auftrag basi setelah delete → salah deteksi duplikat.
export const dynamic = "force-dynamic";

// Cleanup sekali per proses: fitur arsip (AUFTRAG_INACTIVE) sudah dihapus —
// disamakan dengan webapp. Baris lama yang masih ber-status AUFTRAG_INACTIVE
// di DB (sebelum perubahan ini) dihapus permanen saat GET pertama. Idempotent.
let archiveCleanupDone = false;
async function ensureArchiveCleanup(): Promise<void> {
  if (archiveCleanupDone) return;
  archiveCleanupDone = true; // set lebih dulu supaya concurrent GET tidak duplicate
  try {
    await prisma.auftrag.deleteMany({ where: { status: "AUFTRAG_INACTIVE" } });
  } catch (e) {
    console.warn("[auftraege] cleanup AUFTRAG_INACTIVE gagal:", (e as Error).message);
    archiveCleanupDone = false; // izinkan retry nanti
  }
}

export async function GET() {
  await ensureArchiveCleanup();
  const auftraege = await prisma.auftrag.findMany({
    orderBy: { createdAt: "desc" },
    include: { linkedProject: true },
  });
  return NextResponse.json(auftraege);
}

const NEW_STRING_FIELDS = [
  "titelblat", "hotlink", "specialistAtap", "specialistFenster",
  "specialistUmgebung", "specialistTangga", "specialistStahl", "specialistPipa",
  "specialistLantai", "highlightInfo", "postScript", "overtimeNote", "overdateNote",
];

function optionalInt(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === "" || v === null) return null;
  const value = Number(v);
  return Number.isFinite(value) ? value : undefined;
}

export async function POST(req: NextRequest) {
  const guard = await requireWriter();
  if (guard) return guard;
  try {
    const body = await req.json();

    if (!body.auftragNr) {
      return NextResponse.json({ error: "auftragNr is required" }, { status: 400 });
    }

    // ── Parser-controlled fields — DITIMPA saat upsert (data hasil ekstraksi
    //    PDF, boleh di-refresh). Field user-curated (status, coordinator,
    //    coordinatorManual, ket, bemerkungen, rowColor) TIDAK di sini →
    //    preserved saat overwrite. ──────────────────────────────────────────
    const parserData: Record<string, unknown> = {
      projektNo: body.projektNo || "",
      projektort: body.projektort || "",
      projektname: body.projektname || "",
      adresse: body.adresse || "",
      bereichsleitung: body.bereichsleitung || "",
      prioritaet: body.prioritaet || "normal",
      projekttyp: body.projekttyp || "Standardprojekt",
      schwierigkeitsgrad: body.schwierigkeitsgrad || "mittel",
      messverfahren: body.messverfahren || "",
      cadSystem: body.cadSystem || "",
      format: body.format || "",
      lod: body.lod || "",
      budgetBL: Number(body.budgetBL) || 0,
      budgetPL: Number(body.budgetPL) || 0,
      budgetDS: Number(body.budgetDS) || 0,
      budgetMMU: Number(body.budgetMMU) || 0,
      budget3D: Number(body.budget3D) || 0,
      budget2D: Number(body.budget2D) || 0,
      hoursTotal: Number(body.hoursTotal) || Number(body.budget3D) || 0,
      collum: Number(body.collum) || 0,
      timeNeeded: Number(body.timeNeeded) || 0,
      kelebihan: Number(body.kelebihan) || 0,
      video: Boolean(body.video),
      docType: body.docType || "auftrag",
      sourceFilename: body.sourceFilename || null,
    };
    for (const f of NEW_STRING_FIELDS) {
      parserData[f] = body[f] || "";
    }
    // Safely parse date fields — invalid dates become null instead of crashing
    const dateFields = [
      "aufnahmeVon", "aufnahmeBis", "datenToAsia",
      "datenFromAsia", "datenabgabe", "tanggalMulai",
    ] as const;
    for (const f of dateFields) {
      if (body[f]) {
        const d = new Date(body[f]);
        if (!isNaN(d.getTime())) parserData[f] = d;
      }
    }

    // ── UPSERT: kalau auftragNr sudah ada DAN body.upsert === true (dari flow
    //    parse PDF) → TIMPA parser fields, preserve user edits. Kalau create
    //    manual (tanpa flag upsert) → tetap return 409 supaya tidak menimpa
    //    data lama dengan field kosong. ───────────────────────────────────────
    const existingCandidates = await prisma.auftrag.findMany({
      where: { auftragNr: body.auftragNr },
      orderBy: { createdAt: "desc" },
    });
    const isProjectVideo = isProjectVideoIdentity(
      body.docType ?? "auftrag",
      typeof body.format === "string" ? body.format : "",
      Boolean(body.video),
    );
    const manualProjectInfoTarget = !isProjectVideo && (body.docType ?? "auftrag") === "project_info"
      ? existingCandidates.find((a) => a.status === "AUFTRAG")
      : undefined;
    const existing = isProjectVideo
      ? existingCandidates.find((a) => isSameProjectName(a.projektname, String(body.projektname ?? "")))
      : manualProjectInfoTarget ?? existingCandidates[0];

    // Helper: bila record yang disimpan adalah Project Info (docType=project_info)
    // DAN punya projektNo — hapus baris Auftrag (status=AUFTRAG) dengan projektNo
    // sama. Disamakan dengan webapp: PI menggantikan Auftrag; fitur arsip dihapus.
    const isPI = (body.docType ?? "auftrag") === "project_info";
    const projektNo = body.projektNo ? String(body.projektNo) : "";
    async function autoDeleteAuftragSiblings(): Promise<number> {
      if (!isPI || !projektNo) return 0;
      if (isProjectVideo) {
        const siblings = await prisma.auftrag.findMany({
          where: {
            auftragNr: String(body.auftragNr),
            status: "AUFTRAG",
            ...(existing ? { NOT: { id: existing.id } } : {}),
          },
          select: { id: true, projektname: true },
        });
        const ids = siblings
          .filter((a) => isSameProjectName(a.projektname, String(body.projektname ?? "")))
          .map((a) => a.id);
        if (ids.length === 0) return 0;
        const res = await prisma.auftrag.deleteMany({ where: { id: { in: ids } } });
        return res.count;
      }
      const res = await prisma.auftrag.deleteMany({
        where: {
          projektNo,
          status: "AUFTRAG",
          // jangan hapus diri sendiri kalau auftragNr-nya kebetulan sama
          NOT: { auftragNr: String(body.auftragNr) },
        },
      });
      return res.count;
    }

    if (existing) {
      const shouldPromoteManualProjectInfo =
        body.upsert !== true &&
        isPI &&
        !isProjectVideo &&
        existing.status === "AUFTRAG";

      if (shouldPromoteManualProjectInfo) {
        const manualData: Record<string, unknown> = {
          ...parserData,
          status: "PROJECT_INFO",
          docType: "project_info",
          coordinator: body.coordinator || existing.coordinator || "",
          coordinatorManual: body.coordinatorManual || existing.coordinatorManual || "",
          ket: body.ket || existing.ket || "",
          bemerkungen: body.bemerkungen || existing.bemerkungen || "",
        };
        if (body.rowColor) manualData.rowColor = body.rowColor;
        const spareRegister = optionalInt(body.spareRegister);
        if (spareRegister !== undefined) manualData.spareRegister = spareRegister;

        const updated = await prisma.auftrag.update({
          where: { id: existing.id },
          data: manualData as Parameters<typeof prisma.auftrag.update>[0]["data"],
          include: { linkedProject: true },
        });
        const _deletedAuftrag = await autoDeleteAuftragSiblings();
        const me = await getCurrentUser();
        publish("auftrag.updated", { id: updated.id, auftragNr: updated.auftragNr }, me?.name);
        return NextResponse.json({ ...updated, _overwritten: true, _promotedFromAuftrag: true, _deletedAuftrag });
      }

      if (body.upsert === true) {
        const updated = await prisma.auftrag.update({
          where: { id: existing.id },
          data: parserData as Parameters<typeof prisma.auftrag.update>[0]["data"],
          include: { linkedProject: true },
        });
        const _deletedAuftrag = await autoDeleteAuftragSiblings();
        const me = await getCurrentUser();
        publish("auftrag.updated", { id: updated.id, auftragNr: updated.auftragNr }, me?.name);
        return NextResponse.json({ ...updated, _overwritten: true, _deletedAuftrag });
      }
      return NextResponse.json(
        { error: `Projekt No "${body.auftragNr}" sudah ada. Gunakan nomor lain.` },
        { status: 409 },
      );
    }

    // ── CREATE baru — tambah user-curated defaults + inheritance dari sibling.
    //    Fitur auto-archive (AUFTRAG_INACTIVE) dihapus; gantinya PI yang baru
    //    disimpan akan menghapus baris Auftrag sibling lewat
    //    autoDeleteAuftragSiblings() di bawah.
    const data: Record<string, unknown> = {
      ...parserData,
      auftragNr: body.auftragNr,
      coordinator: body.coordinator || "",
      coordinatorManual: body.coordinatorManual || "",
      ket: body.ket || "",
      bemerkungen: body.bemerkungen || "",
      rowColor: body.rowColor || null,
      status: body.status || "AUFTRAG",
    };
    const spareRegister = optionalInt(body.spareRegister);
    if (spareRegister !== undefined) data.spareRegister = spareRegister;

    // Inheritance rowColor + coordinator dari sibling projektNo yang sama —
    // hanya kalau incoming kosong (tidak override nilai user/parser).
    if (projektNo) {
      const siblings = await prisma.auftrag.findMany({
        where: { projektNo },
        orderBy: { createdAt: "asc" },
        select: { rowColor: true, coordinator: true },
      });
      if (siblings.length > 0) {
        if (!data.rowColor) {
          const colored = siblings.find((s) => s.rowColor);
          if (colored?.rowColor) data.rowColor = colored.rowColor;
        }
        if (!data.coordinator) {
          const coord = siblings.find((s) => s.coordinator && s.coordinator !== "");
          if (coord?.coordinator) data.coordinator = coord.coordinator;
        }
      }
    }

    // ── Auto-allocate rowColor UNIK kalau masih null (port webapp pattern) ──
    // Setelah sibling inheritance: kalau tidak ada match (projektNo baru atau
    // belum ada warna ter-assign), alokasikan warna baru via farthest-point
    // sampling perseptual — supaya project numbers berbeda tidak bertabrakan
    // warnanya. Lihat lib/auftraege-colors.ts.
    if (!data.rowColor) {
      const usedRows = await prisma.auftrag.findMany({
        where: { rowColor: { not: null } },
        select: { rowColor: true },
      });
      const used = usedRows.map((r) => r.rowColor!).filter(Boolean);
      data.rowColor = pickUniqueColor(used);
    }

    const auftrag = await prisma.auftrag.create({
      data: data as Parameters<typeof prisma.auftrag.create>[0]["data"],
      include: { linkedProject: true },
    });
    const _deletedAuftrag = await autoDeleteAuftragSiblings();
    const me = await getCurrentUser();
    publish("auftrag.created", { id: auftrag.id, auftragNr: auftrag.auftragNr }, me?.name);
    return NextResponse.json({ ...auftrag, _deletedAuftrag });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[auftraege POST] Error:", msg);

    // Prisma unique constraint violation
    if (msg.includes("Unique constraint")) {
      return NextResponse.json(
        { error: "Projekt No sudah ada. Gunakan nomor lain." },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: "Failed to create Auftrag", detail: msg },
      { status: 500 },
    );
  }
}
