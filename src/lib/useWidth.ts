"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const useIso = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** The width in pixels of the element the ref is attached to, kept up to date as the window or the card is resized. */
export function useWidth<T extends HTMLElement>(initial = 760) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useIso(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => { const w = Math.floor(el.getBoundingClientRect().width); if (w > 0) setWidth(w); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}
