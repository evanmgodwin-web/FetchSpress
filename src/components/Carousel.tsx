"use client";

import type { ReactNode } from "react";
import { CarouselNav, useCarouselTrack } from "@/components/CarouselNav";

/**
 * Cards in a row with the next one peeking in: about 2.5 across on a wide screen, fewer on a narrow one (decision 183, 184).
 * Previous / Next, dots and arrow keys move one card at a time; swiping works on a phone. A native scroll-snap row. Every slide
 * is as tall as the tallest, so the card does not jump in height as you move through it. The controls are the shared CarouselNav.
 */
export function Carousel({ slides, label, noun = "item" }: { slides: ReactNode[]; label: string; noun?: string }) {
  const n = slides.length;
  const { track, view, go, measure, onKey } = useCarouselTrack(n);
  return (
    <div className="carousel" role="group" aria-roledescription="carousel" aria-label={label}>
      <div className="car-track" ref={track} onScroll={measure} onKeyDown={onKey} tabIndex={0}>
        {slides.map((s, i) => (
          <div key={i} className="car-slide" role="group" aria-roledescription="slide" aria-label={`${noun} ${i + 1} of ${n}`}>{s}</div>
        ))}
      </div>
      <CarouselNav view={view} go={go} n={n} noun={noun} />
    </div>
  );
}
