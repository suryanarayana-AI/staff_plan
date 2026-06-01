"use client";

import { useEffect, useRef, useState } from "react";
import AnchoredPortal from "./AnchoredPortal";

// InfoBadge port 100% dari webapp/web/src/components/InfoBadge.tsx.
//
// Icon badge dengan tooltip yang muncul INSTAN saat hover (vs browser-native
// `title=` yang punya 700-1500ms delay) dan STICKY saat klik.
//
// Pattern:
//   - Hover masuk → tooltip muncul (no delay)
//   - Hover keluar → tooltip hilang (kecuali kalau lagi sticky/clicked)
//   - Klik → toggle sticky mode (tooltip persist sampai Escape / klik luar)
//
// Tooltip rendered via AnchoredPortal supaya tidak ter-clip oleh table
// overflow ancestor.

export default function InfoBadge({
  icon,
  content,
  className,
  ariaLabel,
}: {
  /** Karakter icon atau ReactNode (mis. "⚠", "●", emoji, atau SVG). */
  icon: React.ReactNode;
  /** Konten tooltip. String atau ReactNode untuk format lebih kaya. */
  content: React.ReactNode;
  /** Tailwind class tambahan untuk button (warna, ukuran, dll). */
  className?: string;
  ariaLabel?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const [clicked, setClicked] = useState(false);

  // Tooltip visible kalau lagi di-hover ATAU lagi di-klik (sticky mode)
  const visible = hover || clicked;

  // Escape untuk de-activate sticky mode
  useEffect(() => {
    if (!clicked) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setClicked(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [clicked]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onClick={(e) => {
          e.stopPropagation();
          setClicked((c) => !c);
        }}
        aria-label={ariaLabel}
        className={`cursor-pointer inline-flex items-center justify-center ${className ?? ""}`}
      >
        {icon}
      </button>

      {visible && (
        <AnchoredPortal
          anchorRef={buttonRef}
          onClose={() => setClicked(false)}
        >
          <div
            className="text-xs px-2.5 py-1.5 rounded-md shadow-xl max-w-xs whitespace-normal leading-snug"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
          >
            {content}
            {clicked && (
              <div className="mt-1 pt-1 border-t text-[10px] opacity-50" style={{ borderColor: "var(--border-subtle)" }}>
                Esc / klik luar untuk tutup
              </div>
            )}
          </div>
        </AnchoredPortal>
      )}
    </>
  );
}
