"use client";

/**
 * RealtimeProvider — subscribe ke /api/events SSE stream, trigger
 * router.refresh() saat ada event yang relevan dari user lain.
 *
 * Plus: tampilkan toast "actor edit/delete/add auftrag X" dari user lain.
 * Aksi sendiri di-skip (compare actor dengan next-auth /api/auth/session name).
 *
 * Mount sekali di layout — listener auto-bind ke EventSource yang built-in
 * reconnect saat koneksi drop. Port dari webapp RealtimeProvider, diadaptasi
 * ke event auftrag staff_plan + next-auth session.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { pushRealtimeToast } from "./RealtimeToast";

type EventPayload = {
  __actor?: string | null;
  id?: string;
  auftragNr?: string;
  projektname?: string;
  created?: number;
  updated?: number;
  deleted?: number;
};

const AUFTRAG_EVENTS = [
  "auftrag.updated",
  "auftrag.deleted",
  "auftrag.created",
  "auftrag.bulk",
] as const;

const DEBOUNCE_MS = 250;

function displayActor(actor: string | null | undefined): string {
  if (!actor || actor === "") return "Seseorang";
  return actor;
}

function buildToastText(eventType: string, payload: EventPayload): string {
  const who = displayActor(payload.__actor);
  const nr = payload.auftragNr ? ` ${payload.auftragNr}` : "";
  switch (eventType) {
    case "auftrag.updated": return `${who} edit auftrag${nr}`;
    case "auftrag.deleted": return `${who} hapus auftrag${nr}`;
    case "auftrag.created": return `${who} tambah auftrag${nr}`;
    case "auftrag.bulk": {
      const c = payload.created ?? 0;
      const u = payload.updated ?? 0;
      const parts: string[] = [];
      if (c) parts.push(`${c} baru`);
      if (u) parts.push(`${u} update`);
      return `${who} import auftrag (${parts.join(", ") || "0"})`;
    }
    default: return `${who} melakukan perubahan`;
  }
}

function toastVariant(eventType: string): "edit" | "delete" | "create" | "info" {
  if (eventType.endsWith(".deleted")) return "delete";
  if (eventType.endsWith(".created") || eventType.endsWith(".bulk")) return "create";
  if (eventType.endsWith(".updated")) return "edit";
  return "info";
}

export default function RealtimeProvider() {
  const router = useRouter();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [meName, setMeName] = useState<string | null>(null);

  // Load nama user (next-auth) supaya bisa filter aksi sendiri dari toast.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { user?: { name?: string; email?: string } } | null) => {
        if (cancelled || !data?.user) return;
        setMeName(data.user.name ?? data.user.email ?? null);
      })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const es = new EventSource("/api/events");

    function debouncedRefresh() {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        router.refresh();
      }, DEBOUNCE_MS);
    }

    function makeHandler(eventType: string) {
      return (msg: MessageEvent) => {
        debouncedRefresh();
        let payload: EventPayload = {};
        try { payload = JSON.parse(msg.data || "{}"); } catch { /* ignore */ }
        // Skip toast kalau actor = diri sendiri.
        if (meName && payload.__actor === meName) return;
        pushRealtimeToast({
          text: buildToastText(eventType, payload),
          variant: toastVariant(eventType),
        });
      };
    }

    const handlers: Record<string, EventListener> = {};
    for (const name of AUFTRAG_EVENTS) {
      const h = makeHandler(name) as EventListener;
      handlers[name] = h;
      es.addEventListener(name, h);
    }
    es.onerror = () => { /* browser auto-reconnect */ };

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      for (const [name, h] of Object.entries(handlers)) es.removeEventListener(name, h);
      es.close();
    };
  }, [router, meName]);

  return null;
}
