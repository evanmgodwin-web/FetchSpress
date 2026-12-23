"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useReorderHandle } from "@/components/Reorder";
import { useStartsClosed } from "@/components/HomeBoard";

/**
 * The collapsible card (decision 186; registered in docs/Design-System.md). A card whose title row folds the body away, so a page
 * of several cards can be tidied to the ones that matter. Use it for any card on a page of cards; do not hand-roll a toggle.
 *
 * - `id` is stable and unique ("home-todo"); each person's open or closed choice is remembered per browser under it. Until they choose, a card
 *   starts open, except a card pinned to Home, which starts folded to its one-line row (decision 246).
 * - `aside` sits at the right of the title row: a link or a control. It is hidden while the card is closed when `asideOpenOnly`.
 * - `center` sits centered on the card in the title row (a view switch), or centered between the title and the aside when they leave no room for that, and on its own line under the title only on a card narrower than 540px; shown only while the card is open.
 * - `hint` is a short muted note beside the title while the card is closed ("3 open").
 * The body stays mounted while closed, so anything typed or selected inside it is kept.
 */
export function CollapsibleCard({ id, heading, aside, center, asideOpenOnly = false, hint, className, style, label, children }: {
  id: string; heading: ReactNode; aside?: ReactNode; center?: ReactNode; asideOpenOnly?: boolean; hint?: ReactNode; className?: string; style?: CSSProperties; label?: string; children: ReactNode;
}) {
  const key = `fs:card:${id}`;
  const handle = useReorderHandle(); // a grip to drag the card, when it sits in a sortable stack (decision 187)
  const startsClosed = useStartsClosed(id);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key); // "open" or "closed" once the person has chosen
      setOpen(saved === "closed" ? false : saved === "open" ? true : !startsClosed);
    } catch { setOpen(!startsClosed); /* storage blocked: the card just starts the way it would for a new device */ }
  }, [key, startsClosed]);
  function toggle() {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(key, next ? "open" : "closed"); } catch { /* the choice just is not remembered */ }
  }
  const body = `${id}-body`;
  return (
    <section className={`card collapsible${center ? " hascenter" : ""}${open ? "" : " closed"}${className ? " " + className : ""}`} style={style} aria-label={label}>
      <div className="cardhead">
        <h3>
          {handle}
          <button type="button" className="cc-toggle" aria-expanded={open} aria-controls={body} onClick={toggle}>
            <svg className="cc-chev" width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>{heading}</span>
          </button>
          {!open && hint && <span className="cc-hint muted small">{hint}</span>}
        </h3>
        {center && open && <div className="cc-center">{center}</div>}
        {aside && (open || !asideOpenOnly) && <div className="cc-aside">{aside}</div>}
      </div>
      <div id={body} className="cc-body" hidden={!open}>{children}</div>
    </section>
  );
}
