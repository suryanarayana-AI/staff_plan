"use client";

/**
 * Toast stack untuk realtime event awareness dari user lain. Port dari webapp
 * RealtimeToast — auto-dismiss 5 detik, max 5 toast, pause saat hover.
 */

import { useEffect, useState } from "react";

export type ToastItem = {
  id: string;
  text: string;
  variant: "edit" | "delete" | "create" | "info";
  createdAt: number;
};

const MAX_STACK = 5;
const AUTO_DISMISS_MS = 5000;

const listeners: Set<(t: ToastItem) => void> = new Set();

export function pushRealtimeToast(item: Omit<ToastItem, "id" | "createdAt">) {
  const full: ToastItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
  };
  for (const l of listeners) l(full);
}

export default function RealtimeToastStack() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    const onPush = (t: ToastItem) => {
      setToasts((prev) => {
        const next = [...prev, t];
        return next.length > MAX_STACK ? next.slice(-MAX_STACK) : next;
      });
    };
    listeners.add(onPush);
    return () => { listeners.delete(onPush); };
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;
    const now = Date.now();
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const t of toasts) {
      if (hoveredId === t.id) continue;
      const wait = Math.max(0, AUTO_DISMISS_MS - (now - t.createdAt));
      timers.push(
        setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== t.id)), wait)
      );
    }
    return () => { for (const id of timers) clearTimeout(id); };
  }, [toasts, hoveredId]);

  if (toasts.length === 0) return null;

  // Posisi bottom-left supaya tidak bentrok dengan ForbiddenToast (bottom-right).
  return (
    <div className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          onMouseEnter={() => setHoveredId(t.id)}
          onMouseLeave={() => setHoveredId(null)}
          role="status"
          className={[
            "pointer-events-auto rounded-md border shadow-lg backdrop-blur-sm px-3 py-2 text-xs flex items-start gap-2",
            variantClasses(t.variant),
          ].join(" ")}
        >
          <span aria-hidden className="text-base leading-none mt-0.5">{variantIcon(t.variant)}</span>
          <span className="flex-1 leading-snug">{t.text}</span>
          <button
            type="button"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className="opacity-50 hover:opacity-100 text-sm leading-none shrink-0"
            aria-label="Tutup notifikasi"
          >×</button>
        </div>
      ))}
    </div>
  );
}

function variantClasses(v: ToastItem["variant"]): string {
  switch (v) {
    case "edit":   return "bg-blue-500/15 border-blue-500/40 text-blue-800 dark:text-blue-200";
    case "delete": return "bg-red-500/15 border-red-500/40 text-red-800 dark:text-red-200";
    case "create": return "bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-200";
    case "info":
    default:       return "bg-zinc-500/15 border-zinc-500/40 text-zinc-700 dark:text-zinc-300";
  }
}

function variantIcon(v: ToastItem["variant"]): string {
  switch (v) {
    case "edit":   return "✎";
    case "delete": return "✕";
    case "create": return "+";
    case "info":
    default:       return "ⓘ";
  }
}
