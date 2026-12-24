"use client";

import { useEffect, useRef } from "react";

/**
 * A name cut to two lines in a narrow list (the preview column). It gets the hover card with the full name only while it really is cut off,
 * and nothing when it fits. The check runs on load and whenever the column changes width.
 */
export function ClampName({ name }: { name: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => { if (el.scrollHeight > el.clientHeight + 1) el.setAttribute("data-tip", name); else el.removeAttribute("data-tip"); };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [name]);
  return <b ref={ref}>{name}</b>;
}
