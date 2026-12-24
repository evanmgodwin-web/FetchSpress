"use client";

import { useRef, useState, type ReactNode } from "react";
import { snoozeReorder, unsnoozeReorder } from "@/app/(app)/home/snooze-actions";
import { useToast } from "@/components/Toast";
import { DEFAULT_SNOOZE_DAYS, lengthLabel, readLastSnooze, snoozeUntilLabel } from "@/lib/snoozeUi";

const OPEN = 104; // how far a short swipe opens the Snooze panel
const COMMIT = 190; // swiping past this commits the snooze

/**
 * A Reorder soon row that swipes left on a touch screen to snooze its product (decision 248). A short swipe opens a Snooze panel showing the
 * length last used; tapping it snoozes, and swiping on past the panel snoozes straight away. A toast offers Undo. Only touch input swipes, so a
 * mouse still uses the clock icon. Taps on the row's own buttons and links are untouched.
 */
export function SwipeSnooze({ productId, cartons, name, className, children }: { productId: string; cartons: number; name: string; className: string; children: ReactNode }) {
  const { toast } = useToast();
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState(false);
  const start = useRef<{ x: number; y: number; base: number; lock: boolean | null } | null>(null);
  const [days, setDays] = useState(DEFAULT_SNOOZE_DAYS);

  const snooze = async () => {
    const d = readLastSnooze();
    setDx(0);
    const r = await snoozeReorder(productId, d, cartons);
    if (!r.ok) { toast(r.error, { kind: "error" }); return; }
    toast(`${name} snoozed until ${snoozeUntilLabel(d)}`, { action: { label: "Undo", onClick: () => { void unsnoozeReorder(productId); } } });
  };

  const down = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch") return;
    setDays(readLastSnooze());
    start.current = { x: e.clientX, y: e.clientY, base: dx, lock: null };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (s.lock === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) s.lock = Math.abs(mx) > Math.abs(my); // sideways swipe or a scroll
    if (s.lock !== true) return;
    setDrag(true);
    setDx(Math.max(-260, Math.min(0, s.base + mx)));
  };
  const up = () => {
    const s = start.current;
    start.current = null;
    if (!s || s.lock !== true) return;
    setDrag(false);
    if (-dx >= COMMIT) void snooze();
    else setDx(-dx > OPEN / 2 ? -OPEN : 0);
  };

  return (
    <div className={`${className} rc-swipe`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <button type="button" className="rc-swact" tabIndex={dx === -OPEN ? 0 : -1} aria-hidden={dx !== -OPEN} onClick={() => void snooze()}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg>
        <span>Snooze</span><span className="small">{lengthLabel(days)}</span>
      </button>
      <div className="rc-slide" style={{ transform: `translateX(${dx}px)`, transition: drag ? "none" : "transform .2s ease" }}>{children}</div>
    </div>
  );
}
