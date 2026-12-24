"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type SwipeAction = { label: string; icon: ReactNode; onClick: () => void; tone?: "danger" };

const W = 64; // width of one action button

/**
 * A list row that swipes left on a touch screen to show its actions (decision 255; first used by the to-do rows). Only touch input swipes,
 * so a mouse keeps the row's own icon buttons. A short swipe opens the panel; swiping back, tapping an action or touching anywhere else
 * closes it. Nothing destructive happens by swipe alone: Delete still asks first. The drag grip of a sortable row is left alone.
 */
export function SwipeActions({ actions, children, className }: { actions: SwipeAction[]; children: ReactNode; className?: string }) {
  const full = actions.length * W;
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; base: number; lock: boolean | null } | null>(null);
  const open = dx === -full;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setDx(0); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const down = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch" || (e.target as HTMLElement).closest("[data-rl-handle]")) return;
    start.current = { x: e.clientX, y: e.clientY, base: dx, lock: null };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (s.lock === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) s.lock = Math.abs(mx) > Math.abs(my);
    if (s.lock !== true) return;
    setDrag(true);
    setDx(Math.max(-full - 16, Math.min(0, s.base + mx)));
  };
  const up = () => {
    const s = start.current;
    start.current = null;
    if (!s || s.lock !== true) return;
    setDrag(false);
    setDx(-dx > full / 2 ? -full : 0);
  };

  return (
    <div ref={root} className={`swx${className ? ` ${className}` : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="swx-acts" style={{ width: full }}>
        {actions.map((a) => (
          <button key={a.label} type="button" className={`swx-btn${a.tone ? ` ${a.tone}` : ""}`} tabIndex={open ? 0 : -1} aria-hidden={!open} onClick={() => { setDx(0); a.onClick(); }}>
            {a.icon}<span>{a.label}</span>
          </button>
        ))}
      </div>
      <div className="swx-slide" style={{ transform: `translateX(${dx}px)`, transition: drag ? "none" : "transform .2s ease" }}>{children}</div>
    </div>
  );
}
