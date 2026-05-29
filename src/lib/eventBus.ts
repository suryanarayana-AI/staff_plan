/**
 * In-process event bus untuk realtime sync antar tab/komputer.
 *
 * Pattern: mutation endpoint publish() event → SSE endpoint (api/events)
 * broadcast ke semua connected client → client useEffect → router.refresh()
 *
 * **Constraint**: in-process only — works karena kita single Next.js process.
 * Kalau scale ke multi-process / multi-server, ganti ke Redis pubsub.
 *
 * Dev mode HMR: pakai globalThis supaya EventEmitter tetap singleton across
 * hot reload. Port verbatim dari webapp.
 */

import { EventEmitter } from "node:events";

export type RealtimeEvent = {
  /** Event name, mis. "auftrag.updated", "auftrag.deleted" */
  type: string;
  data?: unknown;
  /** Username yang trigger event (dari next-auth session). Empty kalau system. */
  actor?: string;
  ts: number;
};

declare global {
  var __staffPlanEventBus: EventEmitter | undefined;
}

const bus = globalThis.__staffPlanEventBus ?? new EventEmitter();
bus.setMaxListeners(100);
if (process.env.NODE_ENV !== "production") globalThis.__staffPlanEventBus = bus;

export const eventBus = bus;

export function publish(type: string, data?: unknown, actor?: string): void {
  const event: RealtimeEvent = { type, data, actor, ts: Date.now() };
  bus.emit("event", event);
}
