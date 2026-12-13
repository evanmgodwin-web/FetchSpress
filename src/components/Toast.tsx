"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

export type ToastKind = "ok" | "error";
type Item = { id: number; message: string; kind: ToastKind; persistent: boolean; leaving: boolean };
type Options = { kind?: ToastKind; persistent?: boolean };
type Api = { toast: (message: string, options?: Options) => void };

/** Confirmations disappear after 2 seconds (decision 85); a persistent toast stays until it is closed. */
export const TOAST_MS = 2000;
const LEAVE_MS = 200;

const Ctx = createContext<Api>({ toast: () => {} });
export const useToast = (): Api => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(1);
  const timers = useRef<number[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    timers.current.push(window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), LEAVE_MS));
  }, []);

  const toast = useCallback((message: string, options?: Options) => {
    const id = next.current++;
    const item: Item = { id, message, kind: options?.kind ?? "ok", persistent: options?.persistent ?? false, leaving: false };
    setItems((xs) => [...xs.slice(-3), item]);
    if (!item.persistent) timers.current.push(window.setTimeout(() => dismiss(id), TOAST_MS));
  }, [dismiss]);

  useEffect(() => () => { timers.current.forEach((t) => window.clearTimeout(t)); }, []);
  const api = useMemo(() => ({ toast }), [toast]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} className={`toast t-${t.kind}${t.leaving ? " leaving" : ""}`} role={t.kind === "error" ? "alert" : "status"}>
            <span>{t.message}</span>
            {t.persistent && <button type="button" className="toastx" aria-label="Close message" onClick={() => dismiss(t.id)}>×</button>}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
