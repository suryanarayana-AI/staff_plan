"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

// AnchoredPortal port 100% dari webapp/web/src/components/AnchoredPortal.tsx.
//
// Reusable popover container yang anchor ke element via ref, di-render via
// React Portal ke document.body — escape dari overflow:hidden/auto ancestor.
// Posisi popover dihitung dari getBoundingClientRect anchor.
//
// Close behavior:
//   • Klik di luar popover & anchor
//   • Tekan Escape
//   • Scroll di manapun (capture:true, kecuali dari dalam popover sendiri)
//   • Window resize → recompute position
//
// Auto-flip: kalau tidak fit di bawah anchor & ruang di atas lebih lega,
// render di atas anchor.

export default function AnchoredPortal({
  anchorRef,
  onClose,
  children,
  align = "left",
  gap = 4,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
  /**
   * Align popover:
   *   • "left"  → popover left edge sejajar anchor left edge
   *   • "right" → popover right edge sejajar anchor right edge
   */
  align?: "left" | "right";
  /** Jarak vertikal (px) antara bottom anchor dan top popover. */
  gap?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{
    top: number;
    left?: number;
    right?: number;
    maxHeight?: number;
  }>({
    top: -9999,
    left: -9999,
  });

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();

    const VIEWPORT_PAD = 8;
    const popoverHeight = ref.current?.offsetHeight ?? 0;
    const spaceBelow = window.innerHeight - rect.bottom - gap - VIEWPORT_PAD;
    const spaceAbove = rect.top - gap - VIEWPORT_PAD;
    const flipAbove =
      popoverHeight > 0 &&
      popoverHeight > spaceBelow &&
      spaceAbove > spaceBelow;

    const top = flipAbove
      ? Math.max(VIEWPORT_PAD, rect.top - popoverHeight - gap)
      : rect.bottom + gap;

    const maxHeight = Math.max(
      120,
      flipAbove ? spaceAbove : spaceBelow
    );

    if (align === "right") {
      setPos({ top, right: window.innerWidth - rect.right, maxHeight });
    } else {
      setPos({ top, left: rect.left, maxHeight });
    }
  }, [anchorRef, align, gap]);

  useEffect(() => {
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
  }, [updatePosition]);

  useEffect(() => {
    function handleAway(e: MouseEvent) {
      const target = e.target as Node;
      if (
        ref.current && !ref.current.contains(target) &&
        anchorRef.current && !anchorRef.current.contains(target)
      ) {
        onClose();
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    function handleScroll(e: Event) {
      const target = e.target as Node;
      if (ref.current && ref.current.contains(target)) return;
      onClose();
    }

    document.addEventListener("mousedown", handleAway);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    window.addEventListener("resize", updatePosition);
    return () => {
      document.removeEventListener("mousedown", handleAway);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("scroll", handleScroll, { capture: true });
      window.removeEventListener("resize", updatePosition);
    };
  }, [anchorRef, onClose, updatePosition]);

  if (typeof window === "undefined") return null;

  return createPortal(
    <div
      ref={ref}
      style={{
        position: "fixed",
        top: pos.top,
        ...(pos.left !== undefined ? { left: pos.left } : {}),
        ...(pos.right !== undefined ? { right: pos.right } : {}),
        ...(pos.maxHeight !== undefined ? { maxHeight: pos.maxHeight } : {}),
        background: "transparent",
      }}
      // `auftraege-app` → portal ke document.body tetap mewarisi palet webapp
      // (token scope). bg transparan supaya wrapper tak menimpa popover.
      className="auftraege-app z-50"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body
  );
}
