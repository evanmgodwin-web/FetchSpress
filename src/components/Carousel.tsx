"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * Cards in a row with the next one peeking in: about 2.5 across on a wide screen, fewer on a narrow one (decision 183, 184).
 * Previous / Next, dots and arrow keys move one card at a time; swiping works on a phone. A native scroll-snap row. Every slide
 * is as tall as the tallest, so the card does not jump in height as you move through it.
 */
export function Carousel({ slides, label, noun = "item" }: { slides: ReactNode[]; label: string; noun?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ pos: 0, max: 0, first: 1, last: slides.length });
  const n = slides.length;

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

  function go(i: number) {
    const el = track.current; if (!el) return;
    const to = Math.max(0, Math.min(view.max, i));
    el.scrollTo({ left: to * step(), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "ArrowRight") { e.preventDefault(); go(view.pos + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(view.pos - 1); }
  }

  return (
    <div className="carousel" role="group" aria-roledescription="carousel" aria-label={label}>
      <div className="car-track" ref={track} onScroll={measure} onKeyDown={onKey} tabIndex={0}>
        {slides.map((s, i) => (
          <div key={i} className="car-slide" role="group" aria-roledescription="slide" aria-label={`${noun} ${i + 1} of ${n}`}>{s}</div>
        ))}
      </div>
      {view.max > 0 && (
        <div className="car-nav">
          <button type="button" className="car-btn" onClick={() => go(view.pos - 1)} disabled={view.pos === 0} aria-label={`Previous ${noun}`}>‹</button>
          <div className="car-dots">
            {Array.from({ length: view.max + 1 }, (_, i) => <button key={i} type="button" className={i === view.pos ? "on" : undefined} onClick={() => go(i)} aria-label={`Go to ${noun} ${i + 1}`} aria-current={i === view.pos} />)}
          </div>
          <span className="muted small car-count">{view.first === view.last ? `${view.first}` : `${view.first}–${view.last}`} of {n}</span>
          <button type="button" className="car-btn" onClick={() => go(view.pos + 1)} disabled={view.pos >= view.max} aria-label={`Next ${noun}`}>›</button>
        </div>
      )}
    </div>
  );
}
