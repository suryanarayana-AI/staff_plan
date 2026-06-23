"use client";

/**
 * SelisihMulaiCell — angka "X hari kerja" di tabel + hover-card berisi strip
 * visual Selisih Mulai (port dari webapp).
 *
 * UX hover murni (tanpa perlu klik): arahkan kursor ke angka → popover muncul;
 * kursor bisa pindah masuk ke popover untuk membaca (grace delay + popover
 * ikut menahan hover); keluar dari keduanya → hilang. Di-portal lewat
 * AnchoredPortal supaya tidak ter-clip overflow tabel.
 */

import { useRef, useState } from "react";
import AnchoredPortal from "./AnchoredPortal";
import SelisihMulaiStrip, { selisihMulaiBusinessDays } from "./SelisihMulaiStrip";

export default function SelisihMulaiCell({
  toBali,
  startDate,
}: {
  toBali: string;
  startDate: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const days = selisihMulaiBusinessDays(toBali, startDate);

  function show() {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    setOpen(true);
  }
  function scheduleHide() {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setOpen(false), 140);
  }

  if (days === null) return <span style={{ color: "var(--text-disabled)" }}>-</span>;

  return (
    <>
      <span
        ref={ref}
        onMouseEnter={show}
        onMouseLeave={scheduleHide}
        className={`font-mono text-xs font-semibold cursor-help ${days < 0 ? "text-red-600 dark:text-red-400" : ""}`}
        style={days < 0 ? undefined : { color: "var(--text-secondary)" }}
      >
        {days} hari kerja
      </span>

      {open && (
        <AnchoredPortal anchorRef={ref} onClose={() => setOpen(false)}>
          <div
            onMouseEnter={show}
            onMouseLeave={scheduleHide}
            className="w-[380px] max-w-[90vw] rounded-md border p-3 shadow-xl"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--border)", color: "var(--text-primary)" }}
          >
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-60">
              Selisih Mulai
            </div>
            <SelisihMulaiStrip bare toBali={toBali} startDate={startDate} />
          </div>
        </AnchoredPortal>
      )}
    </>
  );
}
