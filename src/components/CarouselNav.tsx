"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

/**
 * The one carousel control (decision 207): Previous, dots, "1–2 of 4", Next, centred under the row. Shared by the AI summary
 * and the supplier price cards. `useCarouselTrack` measures a native scroll-snap row (one card plus its gap is one step) and
 * `CarouselNav` draws the controls. The look is `.car-nav` / `.car-btn` / `.car-dots` in globals.css: outlined round buttons and
 * pill dots in the page's own colours (the AI panel recolours them for its dark card).
 */
export type CarouselView = { pos: number; max: number; first: number; last: number };

export function useCarouselTrack(n: number) {
  const track = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<CarouselView>({ pos: 0, max: 0, first: 1, last: n });

  /** One card plus the gap after it: how far one step moves. */
  const step = useCallback((): number => {
    const el = track.current; const s = el?.firstElementChild as HTMLElement | null;
    if (!el || !s) return 0;
    return s.offsetWidth + (parseFloat(getComputedStyle(el).columnGap) || 0);
  }, []);
  const measure = useCallback(() => {
    const el = track.current; const st = step();
    if (!el || !st) return;
    const max = Math.max(0, Math.ceil((el.scrollWidth - el.clientWidth - 2) / st));
    const pos = Math.max(0, Math.min(max, Math.round(el.scrollLeft / st)));
    const last = Math.max(1, Math.min(n, Math.floor((el.scrollLeft + el.clientWidth + 2) / st)));
    setView((v) => (v.pos === pos && v.max === max && v.last === last && v.first === pos + 1 ? v : { pos, max, first: pos + 1, last }));
  }, [step, n]);
  useEffect(() => {
    measure();
    const el = track.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [measure, n]);

  const go = useCallback((i: number) => {
    const el = track.current; if (!el) return;
    const to = Math.max(0, Math.min(view.max, i));
    el.scrollTo({ left: to * step(), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [view.max, step]);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return; // arrow keys inside a field keep their normal meaning
    if (e.key === "ArrowRight") { e.preventDefault(); go(view.pos + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(view.pos - 1); }
  };
  return { track, view, go, measure, onKey };
}

export function CarouselNav({ view, go, n, noun }: { view: CarouselView; go: (i: number) => void; n: number; noun: string }) {
  if (view.max <= 0) return null;
  return (
    <div className="car-nav">
      <button type="button" className="car-btn" onClick={() => go(view.pos - 1)} disabled={view.pos === 0} aria-label={`Previous ${noun}`}>‹</button>
      <div className="car-dots">
        {Array.from({ length: view.max + 1 }, (_, i) => <button key={i} type="button" className={i === view.pos ? "on" : undefined} onClick={() => go(i)} aria-label={`Go to ${noun} ${i + 1}`} aria-current={i === view.pos ? "true" : undefined} />)}
      </div>
      <span className="muted small car-count">{view.first === view.last ? `${view.first}` : `${view.first}–${view.last}`} of {n}</span>
      <button type="button" className="car-btn" onClick={() => go(view.pos + 1)} disabled={view.pos >= view.max} aria-label={`Next ${noun}`}>›</button>
    </div>
  );
}
