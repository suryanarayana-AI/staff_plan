"use client";

import { useEffect, useState, useTransition } from "react";
import {
  canUndo, canRedo, lastUndoLabel, lastRedoLabel,
  performUndo, performRedo, subscribeUndo,
} from "@/lib/undoStore";

// Button-only — keyboard shortcut (Ctrl+Z / Ctrl+Y) di-handle di page.tsx
// supaya tidak double-fire.
export default function UndoRedoButtons() {
  const [, setTick] = useState(0);
  const [pending, start] = useTransition();

  useEffect(() => subscribeUndo(() => setTick((t) => t + 1)), []);

  const undoLabel = lastUndoLabel();
  const redoLabel = lastRedoLabel();
  const undoEnabled = canUndo() && !pending;
  const redoEnabled = canRedo() && !pending;

  return (
    <div className="flex items-center gap-1 shrink-0">
      <button
        onClick={() => start(() => performUndo().then(() => {}))}
        disabled={!undoEnabled}
        title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : "Tidak ada aksi untuk di-undo"}
        className="px-2 py-1 rounded text-xs border disabled:opacity-30 disabled:cursor-not-allowed transition-colors hover:bg-[var(--nav-hover-bg)]"
        style={{ borderColor: "var(--border)" }}
      >
        ↶ Undo
      </button>
      <button
        onClick={() => start(() => performRedo().then(() => {}))}
        disabled={!redoEnabled}
        title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Shift+Z)` : "Tidak ada aksi untuk di-redo"}
        className="px-2 py-1 rounded text-xs border disabled:opacity-30 disabled:cursor-not-allowed transition-colors hover:bg-[var(--nav-hover-bg)]"
        style={{ borderColor: "var(--border)" }}
      >
        ↷ Redo
      </button>
    </div>
  );
}
