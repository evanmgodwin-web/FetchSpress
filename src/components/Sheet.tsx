"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The one panel for "a quick step over the page" (decision 154): a side drawer on a computer, a bottom sheet on a phone (below 900 px).
 * Matches the bottom-sheet reference: a grab handle, a centered title, big rounded top corners, the page dimmed but still visible behind,
 * and full-width buttons at the bottom. On a phone the sheet can be dragged down to close it.
 *
 * Use it instead of building a new drawer or sheet. Pass `footer` for the buttons that finish the step (they stay in view while the
 * content scrolls); `side` is which edge the drawer comes from on a computer.
 */
export function Sheet({ open, onClose, heading, subtitle, side = "right", footer, children, closeLabel = "Close", className = "" }: {
  open: boolean; onClose: () => void; heading: ReactNode; subtitle?: ReactNode; side?: "left" | "right"; footer?: ReactNode;
  children: ReactNode; closeLabel?: string; className?: string;
}) {
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Escape closes; the page behind stops scrolling on a phone; focus goes back to whatever opened the sheet.
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open], .cutbox")) closeRef.current(); };
    document.addEventListener("keydown", key);
    const phone = window.matchMedia("(max-width: 899px)").matches;
    const before = document.body.style.overflow;
    if (phone) document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = before;
      const o = opener.current;
      if (o && document.contains(o)) o.focus();
    };
  }, [open]);

  // Drag the handle or the title down to close (phones only; the handle is not shown on a computer).
  useEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const grip = el.querySelector<HTMLElement>("[data-sx-grip]");
    if (!grip) return;
    let startY = 0, dy = 0, startT = 0, dragging = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
      dragging = true; startY = e.clientY; dy = 0; startT = Date.now();
      grip.setPointerCapture(e.pointerId); el.style.transition = "none";
    };
    const move = (e: PointerEvent) => { if (!dragging) return; dy = Math.max(0, e.clientY - startY); el.style.transform = `translateY(${dy}px)`; };
    const up = () => {
      if (!dragging) return;
      dragging = false; el.style.transition = "";
      const fast = dy > 40 && (Date.now() - startT) < 250;
      if (dy > 110 || fast) closeRef.current(); else el.style.transform = "";
    };
    grip.addEventListener("pointerdown", down); grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
    return () => { grip.removeEventListener("pointerdown", down); grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); };
  }, [open]);

  if (!open) return null;
  return (
    <>
      <div className="scrim sx-scrim" onClick={onClose} />
      <aside ref={panel} className={`sx sx-${side} ${className}`.trim()} role="dialog" aria-modal="true" aria-label={typeof heading === "string" ? heading : undefined}>
        <div className="sx-grip" data-sx-grip>
          <div className="sx-handle" aria-hidden="true" />
          <header className="sx-head">
            <div className="sx-title"><h3>{heading}</h3>{subtitle && <div className="sx-sub">{subtitle}</div>}</div>
            <button type="button" className="sx-x" aria-label={closeLabel} autoFocus onClick={onClose}>✕</button>
          </header>
        </div>
        <div className="sx-body">{children}</div>
        {footer && <footer className="sx-foot">{footer}</footer>}
      </aside>
    </>
  );
}
