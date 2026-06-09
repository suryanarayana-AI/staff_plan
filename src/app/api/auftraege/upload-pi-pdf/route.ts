import { NextRequest, NextResponse } from "next/server";
import { writeFile, unlink, mkdir, access } from "fs/promises";
import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import os from "os";
import { prisma } from "@/lib/prisma";
import { pickUniqueColor } from "@/lib/colors";
import { requireWriter } from "@/lib/authz";
import { isProjectVideoIdentity, isSameProjectName } from "@/lib/auftragFormat";

const execFileAsync = promisify(execFile);
const PYTHON_CMD = process.platform === "win32" ? "python" : "python3";

export async function POST(req: NextRequest) {
  const guard = await requireWriter();
  if (guard) return guard;
  let tmpPath = "";

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file || !file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "Please upload a PDF file" }, { status: 400 });
    }

    // ── 1. Save to temp & extract ──────────────────────────────────────────
    const buffer = Buffer.from(await file.arrayBuffer());
    // Preserve original filename prefix supaya Python parser bisa extract
    // auftragNr dari pola "61_3296_..." di nama file (line 464-468 di
    // scripts/extract-auftrag.py). Tanpa ini, parser fallback ke text-based
    // extraction yang rentan cross-contamination antar PDF dengan template
    // mirip — 2 PDF beda bisa misparse ke auftragNr yang sama.
    const tmpDir = path.join(os.tmpdir(), "staffplan");
    await mkdir(tmpDir, { recursive: true });
    const origBase = path.basename(file.name, ".pdf").replace(/[^\w-]+/g, "_").slice(0, 80);
    tmpPath = path.join(tmpDir, `${origBase}.${Date.now()}.pdf`);
    await writeFile(tmpPath, buffer);

    const scriptPath = path.join(process.cwd(), "scripts", "extract-auftrag.py");
    try { await access(scriptPath); } catch {
      return NextResponse.json({ error: `Python script not found at: ${scriptPath}` }, { status: 500 });
    }

    let stdout: string;
    try {
      const result = await execFileAsync(PYTHON_CMD, [scriptPath, tmpPath], {
        timeout: 30000, maxBuffer: 10 * 1024 * 1024,
        encoding: "utf8",
        env: { ...process.env, PYTHONIOENCODING: "utf-8" }, // hindari mojibake ß/ü/ä/ö
      });
      stdout = result.stdout;
    } catch (execErr: unknown) {
      const msg = execErr instanceof Error ? execErr.message : String(execErr);
      if (msg.includes("ENOENT")) {
        return NextResponse.json({ error: `'${PYTHON_CMD}' not found` }, { status: 500 });
      }
      return NextResponse.json({ error: "Extraction failed", detail: msg.slice(0, 500) }, { status: 500 });
    }

    const jsonLine = stdout.trim().split("\n").reverse().find((l) => l.startsWith("{"));
    if (!jsonLine) return NextResponse.json({ error: "No JSON from extraction script" }, { status: 500 });

    let extracted: Record<string, unknown>;
    try { extracted = JSON.parse(jsonLine); } catch {
      return NextResponse.json({ error: "Invalid JSON from extraction script" }, { status: 500 });
    }
    if (extracted.error) return NextResponse.json({ error: String(extracted.error) }, { status: 500 });

    const projektNo = (extracted.projektNo as string) || "";
    const auftragNr = (extracted.auftragNr as string) || `PI_${Date.now()}`;
    const cleaned = Object.fromEntries(Object.entries(extracted).filter(([k]) => !k.startsWith("_")));
    const projectName = String(cleaned.projektname ?? "");
    const isProjectVideo = isProjectVideoIdentity(
      "project_info",
      typeof cleaned.format === "string" ? cleaned.format : "",
      Boolean(cleaned.video),
    );

    // ── 2. Match existing Auftraege by projektNo ────────────────────────────
    const existing = projektNo
      ? await prisma.auftrag.findMany({
          where: isProjectVideo
            ? { auftragNr, status: { in: ["AUFTRAG", "PROJECT_INFO"] } }
            : { projektNo, status: { in: ["AUFTRAG", "PROJECT_INFO"] } },
          orderBy: { createdAt: "desc" },
        })
      : [];
    const matchingExisting = isProjectVideo
      ? existing.filter((a) => isSameProjectName(a.projektname, projectName))
      : existing;

    const newEntries = matchingExisting.filter((a) => a.status === "AUFTRAG");
    const piEntries  = matchingExisting.filter((a) => a.status === "PROJECT_INFO");

    let targetId: string;
    let action: "updated" | "created";
    let deactivated = 0;

    if (piEntries.length > 0) {
      // PROJECT_INFO already exists — update it with new PDF
      targetId = piEntries[0].id;
      action = "updated";
      // Hapus baris NEW (status AUFTRAG) lainnya — PI menggantikan Auftrag
      // (fitur arsip dihapus; samakan dengan webapp).
      if (newEntries.length > 0) {
        const r = await prisma.auftrag.deleteMany({
          where: { id: { in: newEntries.map((a) => a.id) } },
        });
        deactivated = r.count;
      }
    } else if (newEntries.length > 0) {
      // Promote the most-recent NEW to PROJECT_INFO, HAPUS sisanya (bukan arsip).
      targetId = newEntries[0].id;
      action = "updated";
      if (newEntries.length > 1) {
        const r = await prisma.auftrag.deleteMany({
          where: { id: { in: newEntries.slice(1).map((a) => a.id) } },
        });
        deactivated = r.count;
      }
    } else {
      // No match — create a new PROJECT_INFO entry from extracted data.
      // rowColor di-alokasikan via pickUniqueColor (port webapp pattern):
      // projektNo baru → warna paling jauh perseptual dari existing.
      const dateFields = ["aufnahmeVon", "aufnahmeBis", "datenToAsia", "datenFromAsia", "datenabgabe", "tanggalMulai"];
      const usedRows = await prisma.auftrag.findMany({
        where: { rowColor: { not: null } },
        select: { rowColor: true },
      });
      const used = usedRows.map((r) => r.rowColor!).filter(Boolean);
      const createData: Record<string, unknown> = {
        auftragNr,
        projektNo,
        projektname: cleaned.projektname || "",
        projektort:  cleaned.projektort  || "",
        status: "PROJECT_INFO",
        rowColor: pickUniqueColor(used),
      };
      for (const f of dateFields) {
        if (cleaned[f]) {
          const d = new Date(cleaned[f] as string);
          if (!isNaN(d.getTime())) createData[f] = d;
        }
      }
      const created = await prisma.auftrag.create({
        data: createData as Parameters<typeof prisma.auftrag.create>[0]["data"],
        include: { linkedProject: true },
      });
      targetId = created.id;
      action = "created";
    }

    // ── 3. Store PDF to permanent location ─────────────────────────────────
    const uploadsDir = path.join(process.cwd(), "public", "uploads", "auftraege");
    await mkdir(uploadsDir, { recursive: true });
    const fileName = `${targetId}-project-info.pdf`;
    await writeFile(path.join(uploadsDir, fileName), buffer);

    // ── 4. Update target record ─────────────────────────────────────────────
    const auftrag = await prisma.auftrag.update({
      where: { id: targetId },
      data: {
        projectInfoPdfPath: `/uploads/auftraege/${fileName}`,
        piUploadedAt: new Date(),
        status: "PROJECT_INFO",
      },
      include: { linkedProject: true },
    });

    return NextResponse.json({ auftrag, deactivated, action });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[upload-pi-pdf] Error:", msg);
    return NextResponse.json({ error: "Failed to process PDF", detail: msg }, { status: 500 });
  } finally {
    if (tmpPath) { try { await unlink(tmpPath); } catch { /* ignore */ } }
  }
}
