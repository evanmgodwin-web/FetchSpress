"use client";

import { useEffect, useState } from "react";
import { setSectionOpen } from "@/components/PageSection";

/** Tabs across a detail page that jump to its sections and stay in view (decision 271). Choosing one opens that section if it is closed. */
export function SectionTabs({ kind, tabs }: { kind: string; tabs: { id: string; anchor: string; label: string; /** Marked with a red dot, for a note flagged Important (decision 289). */ flag?: boolean }[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = (document.querySelector<HTMLElement>(".sectabs")?.getBoundingClientRect().bottom ?? 0) + 24;
      let now = tabs[0]?.id;
      for (const t of tabs) { const el = document.getElementById(t.anchor); if (el && el.getBoundingClientRect().top <= line) now = t.id; }
      // At the very bottom the last short sections can never reach the line, so the one just chosen is left marked.
      if (window.innerHeight + window.scrollY < document.documentElement.scrollHeight - 4) setActive(now);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [tabs]);
  const go = (t: { id: string; anchor: string }) => {
    setSectionOpen(kind, t.id, true);
    setActive(t.id);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => document.getElementById(t.anchor)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" }));
  };
  return (
    <nav className="sectabs" aria-label="Sections of this page">
      {tabs.map((t) => <button key={t.id} type="button" aria-current={active === t.id ? "true" : undefined} onClick={() => go(t)}>{t.label}{t.flag && <><i className="tabdot" aria-hidden="true" /><span className="sr"> (important)</span></>}</button>)}
    </nav>
  );
}
