"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * One row of chips that never wraps (decision 209): extra chips scroll sideways like a carousel, with a soft fade on the edge
 * that has more to see. Touch scrolls natively; a mouse wheel or trackpad moves it sideways while the pointer is over the row.
 */
export function ChipScroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => {
      el.dataset.more = el.scrollWidth > el.clientWidth + 1 ? (el.scrollLeft <= 1 ? "end" : el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 ? "start" : "both") : "none";
    };
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const atStart = el.scrollLeft <= 0 && e.deltaY < 0;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaY > 0;
      if (atStart || atEnd) return; // let the page scroll once the row has reached its end
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    el.addEventListener("wheel", wheel, { passive: false });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", sync); el.removeEventListener("wheel", wheel); ro.disconnect(); };
  }, []);
  return <div ref={ref} className="chipscroll" data-more="none">{children}</div>;
}
