"use client";

import { useEffect, useId, useLayoutEffect, useState, type ReactNode } from "react";

/**
 * A collapsible section, the same on a detail page and in the side pane (decision 271). The choice is remembered per kind of page, not per
 * record: closing Supplier prices on one product keeps it closed on every product and in the product preview, and changes nothing on orders.
 * The body stays mounted while closed, so what was typed in it is kept.
 */
const EVENT = "fs:sections";
const key = (kind: string) => `fs:sections:${kind}`;
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

function closedList(kind: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key(kind)) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
export function setSectionOpen(kind: string, id: string, open: boolean) {
  const rest = closedList(kind).filter((x) => x !== id);
  try { localStorage.setItem(key(kind), JSON.stringify(open ? rest : [...rest, id])); } catch { /* the choice just is not remembered */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { kind, id, open } }));
}

export function PageSection({ kind, id, anchor, heading, badge, summary, aside, children }: {
  kind: string; id: string; /** The element id, when tabs or a link jump to it. */ anchor?: string;
  heading: string; /** A label right after the title, open or closed. */ badge?: ReactNode; /** A short note beside the title while closed. */ summary?: ReactNode; aside?: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const body = useId();
  useBeforePaint(() => {
    setOpen(!closedList(kind).includes(id));
    const hear = (e: Event) => { const d = (e as CustomEvent<{ kind: string; id: string; open: boolean }>).detail; if (d.kind === kind && d.id === id) setOpen(d.open); };
    window.addEventListener(EVENT, hear);
    return () => window.removeEventListener(EVENT, hear);
  }, [kind, id]);
  return (
    <section className="sp-sec" id={anchor}>
      <div className="sp-sh">
        <h4>
          <button type="button" className="sp-tg" aria-expanded={open} aria-controls={body} onClick={() => { setOpen(!open); setSectionOpen(kind, id, !open); }}>
            <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>{heading}</span>
          </button>
          {badge && <span className="sp-badge">{badge}</span>}
          {!open && summary && <span className="sp-sum">{summary}</span>}
        </h4>
        {open && aside && <span className="sp-aside">{aside}</span>}
      </div>
      <div id={body} hidden={!open}>{children}</div>
    </section>
  );
}
