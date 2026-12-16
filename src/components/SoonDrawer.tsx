"use client";

import Link from "next/link";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";

export type SoonItem = { id: string; number: string; supplier: string; line: string };

/** The "Completing soon" stat tile; opens a slide-out list of orders whose production ends soon or is overdue. */
export function SoonDrawer({ items, days, sub }: { items: SoonItem[]; days: number; sub: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <button type="button" className="stat t-violet statbtn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span>Completing soon</span><b>{items.length}</b><small>{sub}. View list</small>
      </button>
      <Sheet open={open} onClose={close} side="left" heading="Completing soon" subtitle={`Production ends within ${days} business days, or is overdue`}>
        {items.length ? (
          <ul className="insights">
            {items.map((x) => (
              <li key={x.id}><Link className="mono" href={`/orders/${x.id}`}>{x.number}</Link> · {x.supplier}<br /><span className="muted small">{x.line}</span></li>
            ))}
          </ul>
        ) : <div className="muted">No orders are due to finish production in the next {days} business days.</div>}
      </Sheet>
    </>
  );
}
