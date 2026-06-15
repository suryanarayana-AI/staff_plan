"use client";

/**
 * ForbiddenToast — interceptor global untuk respons 403 "forbidden".
 *
 * Backend (lib/authz.requireWriter/requireAdmin) mengembalikan:
 *   403 { error: "forbidden", message: 'Aksi ini butuh role "X", kamu role "Y"' }
 *
 * Daripada menambah handling 403 di SETIAP pemanggil fetch, kita patch
 * `window.fetch` SEKALI di app shell: setiap respons 403 forbidden dari API
 * same-origin memunculkan toast peringatan amber. Respons tetap diteruskan apa
 * adanya (di-clone untuk dibaca), jadi error-handling existing tidak berubah.
 *
 * Toast self-contained (tidak butuh library) supaya port webapp ke staff_plan
 * tanpa dependency baru. Antrian sederhana max 3, auto-dismiss 5 detik,
 * throttle pesan identik 3 detik.
 */

import { useEffect, useState } from "react";

type Toast = { id: number; text: string; createdAt: number };

const listeners: Set<(t: Toast) => void> = new Set();
let nextId = 1;
let lastMsg = "";
let lastAt = 0;

function pushToast(text: string): void {
  const now = Date.now();
  if (text === lastMsg && now - lastAt < 3000) return; // throttle pesan identik
  lastMsg = text;
  lastAt = now;
  const t: Toast = { id: nextId++, text, createdAt: now };
  for (const l of listeners) l(t);
}

export default function ForbiddenToast() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Subscribe ke pushToast lokal.
  useEffect(() => {
    const on = (t: Toast) => {
      setToasts((prev) => {
        const next = [...prev, t];
        return next.length > 3 ? next.slice(-3) : next;
      });
    };
    listeners.add(on);
    return () => { listeners.delete(on); };
  }, []);

  // Auto-dismiss tiap toast setelah 5 detik.
  useEffect(() => {
    if (toasts.length === 0) return;
    const now = Date.now();
    const timers = toasts.map((t) =>
      setTimeout(
        () => setToasts((prev) => prev.filter((x) => x.id !== t.id)),
        Math.max(0, 5000 - (now - t.createdAt))
      )
    );
    return () => { timers.forEach(clearTimeout); };
  }, [toasts]);

  // Patch window.fetch sekali (idempotent terhadap StrictMode / HMR).
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;
    const w = window as Window & { __forbiddenPatched?: boolean };
    if (w.__forbiddenPatched) return;
    w.__forbiddenPatched = true;

    const origFetch = window.fetch.bind(window);
    const patched = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const res = await origFetch(input, init);
      if (res.status !== 403) return res;
      try {
        const rawUrl =
          res.url ||
          (typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : (input as Request).url) ||
          "";
        const url = new URL(rawUrl, window.location.origin);
        const sameOrigin = url.origin === window.location.origin;
        const isApi = url.pathname.startsWith("/api/");
        const isJson = (res.headers.get("content-type") || "").includes("application/json");
        if (sameOrigin && isApi && isJson) {
          const data = await res.clone().json().catch(() => null);
          if (data && data.error === "forbidden") {
            const msg =
              typeof data.message === "string" && data.message.trim()
                ? data.message.trim()
                : "Anda tidak punya izin untuk melakukan aksi ini.";
            pushToast(`Akses ditolak — ${msg}`);
          }
        }
      } catch {
        /* jangan biarkan error interceptor mengganggu request asli */
      }
      return res;
    }) as typeof window.fetch;

    window.fetch = patched;
    return () => {
      if (window.fetch === patched) window.fetch = origFetch;
      w.__forbiddenPatched = false;
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto rounded-md border border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200 shadow-lg backdrop-blur-sm px-3 py-2 text-xs flex items-start gap-2"
        >
          <span aria-hidden className="text-base leading-none mt-0.5">⚠</span>
          <span className="flex-1 leading-snug">{t.text}</span>
          <button
            type="button"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className="opacity-50 hover:opacity-100 text-sm leading-none shrink-0"
            aria-label="Tutup notifikasi"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
