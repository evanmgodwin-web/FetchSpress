"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * One card at a time with Previous / Next, dots and arrow keys (decision 183). A native scroll-snap row, so swiping on a phone
 * works too. Every slide is as tall as the tallest, so the card does not jump in height as you move through it.
 */
export function Carousel({ slides, label, noun = "item" }: { slides: ReactNode[]; label: string; noun?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const n = slides.length;

  function go(i: number) {
    const el = track.current; if (!el) return;
    const to = Math.max(0, Math.min(n - 1, i));
    el.scrollTo({ left: to * el.clientWidth, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setAt(to);
  }
  function onScroll() {
    const el = track.current; if (!el || !el.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== at) setAt(Math.max(0, Math.min(n - 1, i)));
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); }
  }

  return (
    <div className="carousel" role="group" aria-roledescription="carousel" aria-label={label}>
      <div className="car-track" ref={track} onScroll={onScroll} onKeyDown={onKey} tabIndex={0}>
        {slides.map((s, i) => (
          <div key={i} className="car-slide" role="group" aria-roledescription="slide" aria-label={`${noun} ${i + 1} of ${n}`} aria-hidden={i !== at}>{s}</div>
        ))}
      </div>
      {n > 1 && (
        <div className="car-nav">
          <button type="button" className="car-btn" onClick={() => go(at - 1)} disabled={at === 0} aria-label={`Previous ${noun}`}>‹</button>
          <div className="car-dots">
            {slides.map((_, i) => <button key={i} type="button" className={i === at ? "on" : undefined} onClick={() => go(i)} aria-label={`Go to ${noun} ${i + 1}`} aria-current={i === at} />)}
          </div>
          <span className="muted small car-count">{at + 1} / {n}</span>
          <button type="button" className="car-btn" onClick={() => go(at + 1)} disabled={at === n - 1} aria-label={`Next ${noun}`}>›</button>
        </div>
      )}
    </div>
  );
}
