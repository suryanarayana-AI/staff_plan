"use client";

/**
 * SelisihMulaiStrip — visual rentang "Selisih Mulai" (port dari webapp).
 *
 * Strip per-hari dari To Bali → Tanggal Mulai supaya user langsung lihat
 * rentangnya tanpa hitung manual di kalender:
 *   - hari kerja (dihitung) = blok solid accent
 *   - weekend (Sabtu/Minggu) = blok pudar (tidak dihitung)
 *   - To Bali = sel anchor (outline, titik awal — tidak dihitung)
 *   - Tanggal Mulai = sel target (diberi ring)
 * Jumlah blok solid SAMA dengan nilai "X hari kerja" (businessDayDiff).
 *
 * Self-contained (parse ISO / dd.mm.yyyy + hitung hari kerja sendiri) supaya
 * tidak bergantung pada helper form/auftragSort.
 */

const MAX_CELLS = 92; // ~3 bulan; di atas ini strip dipotong (+ "…").

/** Parse nilai tanggal form: ISO (mungkin dgn waktu) atau dd.mm.yyyy / dd-mm-yy. */
function parseDate(value: string | null | undefined): Date | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;

  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const dmy = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) return d;
    return null;
  }

  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function isWeekend(d: Date): boolean {
  const day = d.getDay();
  return day === 0 || day === 6;
}

/** Selisih hari kerja (tanpa weekend), bertanda. start = To Bali, end = Tgl Mulai. */
function businessDayDiff(start: Date, end: Date): number {
  if (start.getTime() === end.getTime()) return 0;
  const direction: 1 | -1 = end.getTime() > start.getTime() ? 1 : -1;
  const cursor = new Date(start);
  let days = 0;
  while (cursor.getTime() !== end.getTime()) {
    cursor.setDate(cursor.getDate() + direction);
    if (!isWeekend(cursor)) days += direction;
  }
  return days;
}

/** Selisih hari kerja dari To Bali → Tanggal Mulai (input string). null kalau invalid. */
export function selisihMulaiBusinessDays(toBali: string, startDate: string): number | null {
  const a = parseDate(toBali);
  const b = parseDate(startDate);
  if (!a || !b) return null;
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return businessDayDiff(a, b);
}

function fmt(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}

export default function SelisihMulaiStrip({
  toBali,
  startDate,
  bare = false,
}: {
  toBali: string;
  startDate: string;
  /** Tanpa kotak luar (border/bg/padding) — untuk dipakai di dalam popover. */
  bare?: boolean;
}) {
  const tb = parseDate(toBali);
  const sm = parseDate(startDate);

  if (!tb || !sm) {
    return (
      <div className="px-2.5 py-1.5 text-xs italic opacity-40">
        Isi To Bali &amp; Tanggal Mulai untuk melihat rentang.
      </div>
    );
  }

  tb.setHours(0, 0, 0, 0);
  sm.setHours(0, 0, 0, 0);
  const count = businessDayDiff(tb, sm);
  const tbTime = tb.getTime();
  const smTime = sm.getTime();
  const startTime = Math.min(tbTime, smTime);
  const endTime = Math.max(tbTime, smTime);
  const leftIsToBali = tbTime <= smTime;

  const cells: { date: Date; weekend: boolean; anchor: boolean; target: boolean }[] = [];
  const cursor = new Date(startTime);
  let truncated = false;
  while (cursor.getTime() <= endTime) {
    if (cells.length >= MAX_CELLS) { truncated = true; break; }
    const day = cursor.getDay();
    cells.push({
      date: new Date(cursor),
      weekend: day === 0 || day === 6,
      anchor: cursor.getTime() === tbTime,
      target: cursor.getTime() === smTime,
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  // Info minggu — hanya relevan saat rentang melewati weekend.
  const weekendCount = cells.reduce(
    (n, c, i) => n + (c.weekend && (i === 0 || !cells[i - 1].weekend) ? 1 : 0),
    0,
  );
  const spanDays = Math.round((endTime - startTime) / 86400000);
  const weekText = (() => {
    const w = Math.floor(spanDays / 7);
    const d = spanDays % 7;
    const parts: string[] = [];
    if (w > 0) parts.push(`${w} minggu`);
    if (d > 0) parts.push(`${d} hari`);
    return parts.join(" ") || "0 hari";
  })();

  return (
    <div
      className={bare ? "space-y-1.5" : "rounded-md border px-2.5 py-2 space-y-1.5"}
      style={bare ? undefined : { background: "var(--background)", borderColor: "var(--border)" }}
    >
      {/* Badge */}
      <div className="flex items-center gap-1.5 text-xs">
        <span className="font-semibold" style={{ color: "var(--accent)" }}>{count} hari kerja</span>
        <span className="opacity-40">· {fmt(tb)} → {fmt(sm)}</span>
      </div>
      {weekendCount > 0 && (
        <div className="text-[10px] opacity-55">
          Rentang {weekText} · melewati {weekendCount} weekend
        </div>
      )}

      {/* Strip */}
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-right text-[9px] leading-tight opacity-50">
          {leftIsToBali ? "To Bali" : "Tgl Mulai"}<br />{fmt(new Date(startTime))}
        </span>
        <div className="min-w-0 flex-1 overflow-x-auto pb-2 [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[var(--border)]">
          <div className="flex items-center gap-[2px]">
            {cells.map((c, i) => (
              <div
                key={i}
                title={`${fmt(c.date)}${
                  c.anchor ? " · To Bali" : c.target ? " · Tanggal Mulai" : c.weekend ? " · weekend" : " · hari kerja"
                }`}
                className={[
                  "h-5 w-2.5 shrink-0 rounded-sm",
                  c.target && !c.anchor && !c.weekend
                    ? "ring-1 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--background)]"
                    : "",
                ].join(" ")}
                style={
                  c.weekend
                    ? { background: "var(--border)", opacity: 0.6 }
                    : c.anchor
                      ? { background: "transparent", border: "1px solid var(--accent)" }
                      : { background: "var(--accent)" }
                }
              />
            ))}
            {truncated && <span className="pl-1 text-[10px] opacity-50">…</span>}
          </div>
        </div>
        <span className="w-16 shrink-0 text-[9px] leading-tight opacity-50">
          {leftIsToBali ? "Tgl Mulai" : "To Bali"}<br />{fmt(new Date(endTime))}
        </span>
      </div>

      {/* Legenda */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[9px] opacity-50">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--accent)" }} /> hari kerja
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--border)", opacity: 0.6 }} /> weekend
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ border: "1px solid var(--accent)" }} /> To Bali
        </span>
      </div>
    </div>
  );
}
