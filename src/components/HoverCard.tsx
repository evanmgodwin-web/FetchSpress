"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useCardPlacement } from "@/lib/useCardPlacement";
import type { Box } from "@/lib/hoverPosition";

/**
 * A hover card with rich content (decision 98): a list, a few lines, anything. The trigger is a real button, so it works with the
 * keyboard (focus opens it), with a mouse (hover opens it and the pointer can move into the card) and on a phone (tap toggles it).
 * Escape or a click elsewhere closes it. For plain text use a data-tip attribute instead.
 */
export function HoverCard({ label, content, children, className }: { label: string; content: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const placed = useCardPlacement(open, box, cardRef, open);
  const id = useRef(`hc-${Math.random().toString(36).slice(2, 8)}`).current;

  function measure() {
    const r = trigger.current?.getBoundingClientRect();
    if (r) setBox({ left: r.left, top: r.top, width: r.width, height: r.height });
  }
  function openSoon(delay: number) { clearTimeout(timer.current); timer.current = setTimeout(() => { measure(); setOpen(true); }, delay); }
  function closeSoon(delay: number) { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), delay); }

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !cardRef.current?.contains(t)) setOpen(false);
    };
    const away = () => setOpen(false);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", down);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <>
      <button ref={trigger} type="button" className={`hctrigger${className ? ` ${className}` : ""}`} aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
        onPointerEnter={(e) => { if (e.pointerType !== "touch") openSoon(120); }}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") closeSoon(160); }}
        onFocus={() => openSoon(0)}
        onBlur={() => closeSoon(120)}
        onClick={(e) => { e.stopPropagation(); clearTimeout(timer.current); measure(); setOpen((v) => !v); }}>
        {children}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={cardRef} id={id} role="dialog" aria-label={label} className={`hcard hrich${placed ? ` ${placed.side} in` : ""}`}
          style={{ left: placed?.left ?? 0, top: placed?.top ?? 0, visibility: placed ? "visible" : "hidden", ["--arrow" as string]: `${placed?.arrow ?? 20}px` }}
          onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={() => closeSoon(160)}>
          {content}
        </div>,
        document.body,
      )}
    </>
  );
}
