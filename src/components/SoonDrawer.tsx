"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type SoonItem = { id: string; number: string; supplier: string; line: string };

/** The "Completing soon" stat tile; opens a slide-out list of orders whose production ends soon or is overdue. */
export function SoonDrawer({ items, days, sub }: { items: SoonItem[]; days: number; sub: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button ref={btn} type="button" className="stat t-violet statbtn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span>Completing soon</span><b>{items.length}</b><small>{sub}. View list</small>
      </button>
      {open && (
        <>
          <div className="scrim" onClick={close} />
          <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="soonTitle">
            <header>
              <div><h3 id="soonTitle">Completing soon</h3><div className="muted small">Production ends within {days} business days, or is overdue</div></div>
              <button type="button" className="drawerx" aria-label="Close" autoFocus onClick={close}>✕</button>
            </header>
            <div className="drawerbody">
              {items.length ? (
                <ul className="insights">
                  {items.map((x) => (
                    <li key={x.id}><Link className="mono" href={`/orders/${x.id}`}>{x.number}</Link> · {x.supplier}<br /><span className="muted small">{x.line}</span></li>
                  ))}
                </ul>
              ) : <div className="muted">No orders are due to finish production in the next {days} business days.</div>}
            </div>
          </aside>
        </>
      )}
    </>
  );
}
