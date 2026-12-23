"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Measures the pinned top of a list page (decision 241): the workspace bar, the title row and the search row stack under each other at the
 * top of the window, and the table's column titles stick below them. Each one needs to know how tall the ones above it are, which
 * depends on the page and the window, so this writes the running totals to CSS variables (--stk-a, --stk-b, --stk-c on the root) and keeps them current.
 */
export function StickyOffsets() {
  const path = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    const ro = new ResizeObserver(() => schedule());
    const watched = new Set<Element>();
    function measure() {
      frame = 0;
      const bar = document.querySelector<HTMLElement>(".appbar");
      const head = document.querySelector<HTMLElement>(".listpage>.pagehead");
      const tool = document.querySelector<HTMLElement>(".listpage>.toolrow");
      const a = bar?.offsetHeight ?? 0;
      const b = a + (head?.offsetHeight ?? 0);
      const c = b + (tool?.offsetHeight ?? 0);
      root.style.setProperty("--stk-a", `${a}px`);
      root.style.setProperty("--stk-b", `${b}px`);
      root.style.setProperty("--stk-c", `${c}px`);
      for (const el of [bar, head, tool]) if (el && !watched.has(el)) { ro.observe(el); watched.add(el); }
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
    const mo = new MutationObserver(schedule);
    const main = document.querySelector("main.page");
    if (main) mo.observe(main, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", schedule); watched.clear(); };
  }, [path]);
  return null;
}
