"use client";

import { useEffect, useRef } from "react";

/**
 * A name cut off in a narrow list or a pane title (cut to two lines, or one line with an ellipsis). It gets the hover card with the full name only while it really is cut off,
 * and nothing when it fits. The check runs on load and whenever the column changes width.
 */
export function ClampName({ name, tag = "b", className }: { name: string; tag?: "b" | "h1" | "h2" | "span"; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => { if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) el.setAttribute("data-tip", name); else el.removeAttribute("data-tip"); };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [name]);
  const Tag = tag as "b";
  return <Tag ref={ref} className={className}>{name}</Tag>;
}
