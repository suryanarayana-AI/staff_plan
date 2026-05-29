// Undo/redo store — singleton in-memory. Port dari webapp.
//
// Stores actions sebagai pasangan fungsi { undo, redo }. Cocok untuk operasi
// asinkron via API (PUT field, move status, dll). Tidak dipersist ke
// localStorage karena fungsi tidak bisa diserialisasi — stack kosong saat full
// page reload (acceptable untuk fitur undo).

export type Action = {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
};

const past: Action[] = [];
const future: Action[] = [];
const listeners = new Set<() => void>();
const MAX_HISTORY = 50;

function notify() {
  for (const l of listeners) l();
}

export function pushAction(a: Action) {
  past.push(a);
  if (past.length > MAX_HISTORY) past.shift();
  future.length = 0; // aksi baru → buang stack redo
  notify();
}

export async function performUndo(): Promise<boolean> {
  const a = past.pop();
  if (!a) return false;
  try {
    await a.undo();
    future.push(a);
    return true;
  } catch (err) {
    past.push(a);
    console.error("Undo failed:", err);
    return false;
  } finally {
    notify();
  }
}

export async function performRedo(): Promise<boolean> {
  const a = future.pop();
  if (!a) return false;
  try {
    await a.redo();
    past.push(a);
    return true;
  } catch (err) {
    future.push(a);
    console.error("Redo failed:", err);
    return false;
  } finally {
    notify();
  }
}

export function canUndo(): boolean { return past.length > 0; }
export function canRedo(): boolean { return future.length > 0; }
export function lastUndoLabel(): string | undefined { return past.at(-1)?.label; }
export function lastRedoLabel(): string | undefined { return future.at(-1)?.label; }

export function subscribeUndo(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
