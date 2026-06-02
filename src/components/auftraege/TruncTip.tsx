"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Teks dengan truncate + tooltip CUSTOM (pengganti native `title`):
 *   - Muncul CEPAT (~120ms, vs native ~1 detik) dan hilang langsung.
 *   - Hanya tampil kalau teks BENAR-BENAR terpotong (scrollWidth > clientWidth).
 *   - Bertema (pakai token --bg-elevated/--border/--text-primary).
 *   - Di-portal ke document.body + class `auftraege-app` supaya:
 *       (a) tidak ter-clip oleh `overflow:hidden` sel tabel,
 *       (b) tetap mewarisi palet webapp walau di luar scope.
 */
export default function TruncTip({
  label,
  className = "",
  style,
  children,
  delay = 120,
}: {
  /** Teks penuh untuk tooltip (juga jadi konten default kalau `children` kosong). */
  label: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  delay?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tip, setTip] = useState<{ left: number; top: number } | null>(null);

  const clear = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  };
  // Bersihkan timer kalau komponen unmount (mis. baris ke-recycle saat virtual scroll).
  useEffect(() => clear, []);

  const handleEnter = () => {
    const el = ref.current;
    if (!el || !label) return;
    if (el.scrollWidth <= el.clientWidth) return; // tidak terpotong → tak perlu tooltip
    clear();
    timer.current = setTimeout(() => {
      const r = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 308));
      setTip({ left, top: r.top });
    }, delay);
  };
  const handleLeave = () => { clear(); setTip(null); };

  return (
    <>
      <span
        ref={ref}
        className={`truncate block ${className}`}
        style={style}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      >
        {children ?? (label || <span style={{ color: "var(--text-disabled)" }}>–</span>)}
      </span>
      {tip && typeof window !== "undefined" && createPortal(
        <div
          className="auftraege-app pointer-events-none fixed z-[60] max-w-[300px] rounded-md px-2 py-1 text-[11px] leading-snug shadow-lg"
          style={{
            left: tip.left,
            top: tip.top - 6,
            transform: "translateY(-100%)",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
            whiteSpace: "normal",
          }}
        >
          {label}
        </div>,
        document.body,
      )}
    </>
  );
}
