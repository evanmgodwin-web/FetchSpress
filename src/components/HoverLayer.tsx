"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCardPlacement } from "@/lib/useCardPlacement";
import type { Box } from "@/lib/hoverPosition";

/**
 * The one place plain hover text is drawn (decision 98). Anything with a data-tip attribute shows its text in the shared hover
 * card on mouse hover and on keyboard focus (and on a tap, which focuses it). Use data-tip instead of the browser's title attribute.
 * Mounted once, in the root layout.
 */
export function HoverLayer() {
  const [tip, setTip] = useState<{ text: string; box: Box } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const placed = useCardPlacement(!!tip, tip?.box ?? null, cardRef, tip?.text);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest("[data-tip]") : null);
    const hide = () => {
      if (timer) clearTimeout(timer);
      current?.removeAttribute("aria-describedby");
      current = null;
      setTip(null);
    };
    const show = (el: Element, delay: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const text = el.getAttribute("data-tip");
        if (!text) return;
        current?.removeAttribute("aria-describedby");
        current = el;
        el.setAttribute("aria-describedby", "hover-tip");
        const r = el.getBoundingClientRect();
        setTip({ text, box: { left: r.left, top: r.top, width: r.width, height: r.height } });
      }, delay);
    };
    const over = (e: PointerEvent) => { const el = find(e.target); if (el && el !== current) show(el, e.pointerType === "touch" ? 0 : 140); };
    const out = (e: PointerEvent) => { const el = find(e.target); if (el && !el.contains(e.relatedTarget as Node | null)) hide(); };
    const focusin = (e: FocusEvent) => { const el = find(e.target); if (el) show(el, 0); };
    const focusout = () => hide();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    const down = (e: PointerEvent) => { if (!find(e.target)) hide(); };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("focusin", focusin);
    document.addEventListener("focusout", focusout);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("focusin", focusin);
      document.removeEventListener("focusout", focusout);
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", down);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);

  if (!tip || typeof document === "undefined") return null;
  return createPortal(
    <div ref={cardRef} id="hover-tip" role="tooltip" className={`hcard htext${placed ? ` ${placed.side} in` : ""}`}
      style={{ left: placed?.left ?? 0, top: placed?.top ?? 0, visibility: placed ? "visible" : "hidden", ["--arrow" as string]: `${placed?.arrow ?? 20}px` }}>
      {tip.text}
    </div>,
    document.body,
  );
}
