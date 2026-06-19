import { useState, useCallback, useEffect, useRef } from "react";

const MAX_HISTORY = 50;

export function useUndoRedo<T>(initialState: T) {
  const [history, setHistory] = useState<T[]>([initialState]);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(index);
  const historyRef = useRef(history);

  // Mirror state ke ref di EFFECT (bukan saat render) — menulis ref saat render
  // melanggar react-hooks/refs. Handler (push/undo/redo) berjalan setelah commit,
  // jadi tetap membaca nilai terbaru.
  useEffect(() => {
    indexRef.current = index;
    historyRef.current = history;
  });

  const current = history[index];

  const push = useCallback((state: T) => {
    setHistory((prev) => {
      const next = [...prev.slice(0, indexRef.current + 1), state];
      return next.slice(-MAX_HISTORY);
    });
    setIndex((prev) => Math.min(prev + 1, MAX_HISTORY - 1));
  }, []);

  const undo = useCallback(() => {
    setIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const redo = useCallback(() => {
    setIndex((prev) => Math.min(historyRef.current.length - 1, prev + 1));
  }, []);

  const canUndo = index > 0;
  const canRedo = index < history.length - 1;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        if (indexRef.current > 0) setIndex((p) => Math.max(0, p - 1));
      }
      if (ctrl && (e.key === "y" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        setIndex((p) => Math.min(historyRef.current.length - 1, p + 1));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return { current, push, undo, redo, canUndo, canRedo };
}
