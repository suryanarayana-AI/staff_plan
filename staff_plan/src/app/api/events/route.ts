/**
 * GET /api/events — Server-Sent Events stream untuk realtime sync.
 * Port verbatim dari webapp (web/src/app/api/events/route.ts).
 */

import type { NextRequest } from "next/server";
import { eventBus, type RealtimeEvent } from "@/lib/eventBus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      safeEnqueue(": connected\n\n");

      const listener = (event: RealtimeEvent) => {
        let dataStr;
        try {
          const payload = {
            ...(typeof event.data === "object" && event.data !== null ? event.data : {}),
            __actor: event.actor ?? null,
          };
          dataStr = JSON.stringify(payload);
        } catch {
          dataStr = "null";
        }
        safeEnqueue(`event: ${event.type}\ndata: ${dataStr}\nid: ${event.ts}\n\n`);
      };
      eventBus.on("event", listener);

      // Heartbeat — keep connection alive lewat proxy.
      const heartbeat = setInterval(() => {
        safeEnqueue(`: heartbeat ${Date.now()}\n\n`);
      }, 25_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        eventBus.off("event", listener);
        try { controller.close(); } catch { /* ignore */ }
      };
      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
