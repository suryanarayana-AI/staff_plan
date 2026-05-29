"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type ContextMenuItem =
  | { type: "divider" }
  | { type: "header"; label: string }
  | {
      type: "item";
      label: string;
      hint?: string;
      icon?: React.ReactNode;
      variant?: "default" | "primary" | "danger";
      onSelect: () => void;
      disabled?: boolean;
    };

type Props = {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
};

const EDGE_PAD = 8;

export default function GanttContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - EDGE_PAD;
    const maxY = window.innerHeight - rect.height - EDGE_PAD;
    setPos({
      x: Math.max(EDGE_PAD, Math.min(x, maxX)),
      y: Math.max(EDGE_PAD, Math.min(y, maxY)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onScroll = () => onClose();
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("contextmenu", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("contextmenu", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-[60] min-w-[220px] rounded-lg py-1 shadow-xl"
      style={{ left: pos.x, top: pos.y, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) => {
        if (it.type === "divider") {
          return (
            <div
              key={i}
              className="my-1 h-px"
              style={{ background: "var(--border-subtle)" }}
            />
          );
        }
        if (it.type === "header") {
          return (
            <div
              key={i}
              className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide"
              style={{ color: "var(--text-muted)" }}
            >
              {it.label}
            </div>
          );
        }
        const baseColor =
          it.variant === "primary" ? "#2563eb"
          : it.variant === "danger" ? "#dc2626"
          : undefined;
        return (
          <button
            key={i}
            role="menuitem"
            type="button"
            disabled={it.disabled}
            onClick={() => { if (it.disabled) return; it.onSelect(); onClose(); }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            style={{ color: baseColor ?? "var(--text-secondary)" }}
            onMouseEnter={e => { if (!it.disabled) (e.currentTarget as HTMLButtonElement).style.background = "var(--nav-hover-bg)"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ""; }}
          >
            {it.icon && <span className="flex h-4 w-4 shrink-0 items-center justify-center">{it.icon}</span>}
            <span className="flex-1 truncate">{it.label}</span>
            {it.hint && (
              <span className="ml-2 shrink-0 text-[10px]" style={{ color: "var(--text-muted)" }}>
                {it.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
