import { NextRequest, NextResponse } from "next/server";
import { writeFile, unlink, mkdir, access } from "fs/promises";
import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import os from "os";
import { requireWriter } from "@/lib/authz";

const execFileAsync = promisify(execFile);

// Use python3 on Linux/macOS, python on Windows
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

    // Save to temp file — preserve original filename PREFIX supaya Python
    // parser bisa extract auftragNr dari pola "61_3296_..." di nama file.
    //
    // Pattern: sanitize original filename (replace special chars), prepend ke
    // unique suffix. Hasil: "61_3346_Auftrag_ING_.1234567890.pdf"
    // Tanpa ini, temp file generik "auftrag_<ts>.pdf" bikin parser fallback ke
    // text-based extraction → 2 PDF bisa mismatch auftragNr (cross-contamination
    // kalau isi PDF punya referensi project lain).
    const buffer = Buffer.from(await file.arrayBuffer());
    const tmpDir = path.join(os.tmpdir(), "staffplan");
    await mkdir(tmpDir, { recursive: true });
    // Sanitize: keep alnum + underscore, replace lainnya jadi underscore,
    // strip .pdf extension (akan ditambah lagi). Anti path-traversal sekaligus.
    const origBase = path.basename(file.name, ".pdf").replace(/[^\w-]+/g, "_").slice(0, 80);
    tmpPath = path.join(tmpDir, `${origBase}.${Date.now()}.pdf`);
    await writeFile(tmpPath, buffer);

    // Verify Python script exists
    const scriptPath = path.join(process.cwd(), "scripts", "extract-auftrag.py");
    try {
      await access(scriptPath);
    } catch {
      return NextResponse.json(
        { error: `Python script not found at: ${scriptPath}` },
        { status: 500 },
      );
    }

    // Run Python extraction script
    let stdout: string, stderr: string;
    try {
      const docType = String(formData.get("docType") || "auftrag");
      const result = await execFileAsync(PYTHON_CMD, [scriptPath, tmpPath, docType], {
        timeout: 30000,
        maxBuffer: 10 * 1024 * 1024, // 10 MB — large PDFs can produce verbose output
        encoding: "utf8",            // decode stdout sebagai UTF-8
        // Paksa Python menulis stdout UTF-8 (Windows default cp1252 → mojibake
        // ß/ü/ä/ö jadi). Wajib supaya nama Jerman utuh sampai DB/UI.
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      });
      stdout = result.stdout;
      stderr = result.stderr;
    } catch (execErr: unknown) {
      // execFile throws if exit code != 0 or command not found
      const msg = execErr instanceof Error ? execErr.message : String(execErr);
      console.error("[extract-pdf] exec error:", msg);

      if (msg.includes("ENOENT")) {
        return NextResponse.json(
          { error: `'${PYTHON_CMD}' not found — install Python 3 on the server` },
          { status: 500 },
        );
      }
      return NextResponse.json(
        { error: "Python extraction script failed", detail: msg.slice(0, 500) },
        { status: 500 },
      );
    }

    if (stderr) console.warn("[extract-pdf] Python stderr:", stderr);

    // Parse JSON — grab only the last JSON line (skip any warnings/logs)
    const lines = stdout.trim().split("\n");
    const jsonLine = lines.reverse().find((l) => l.startsWith("{"));

    if (!jsonLine) {
      console.error("[extract-pdf] No JSON in stdout:", stdout.slice(0, 500));
      return NextResponse.json(
        { error: "Python script did not return valid JSON", detail: stdout.slice(0, 500) },
        { status: 500 },
      );
    }

    let extracted: Record<string, unknown>;
    try {
      extracted = JSON.parse(jsonLine);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON from Python script", detail: jsonLine.slice(0, 500) },
        { status: 500 },
      );
    }

    if (extracted.error) {
      return NextResponse.json({ error: String(extracted.error) }, { status: 500 });
    }

    // Surface library errors as warnings so frontend can show them
    const warnings: string[] = [];
    if (extracted._pdfplumber_error) warnings.push(`pdfplumber: ${extracted._pdfplumber_error}`);
    if (extracted._fitz_error) warnings.push(`fitz: ${extracted._fitz_error}`);
    if (extracted._missing_libs) warnings.push(String(extracted._missing_libs));

    return NextResponse.json({
      extracted,
      pages: extracted._pages || 1,
      ...(warnings.length ? { warnings } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[extract-pdf] Error:", msg);
    return NextResponse.json(
      { error: "Failed to parse PDF", detail: msg },
      { status: 500 },
    );
  } finally {
    if (tmpPath) {
      try { await unlink(tmpPath); } catch { /* ignore */ }
    }
  }
}
