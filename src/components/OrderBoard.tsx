"use client";

import { useState } from "react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { StatusChip } from "@/components/Chip";
import { Sheet } from "@/components/Sheet";
import { OrderThumbStrip } from "@/components/OrderThumbStrip";
import { fmtDate, money } from "@/lib/format";
import { basisNote, paceLine, type Pace } from "@/lib/orderBoard";
import type { OrderThumbs } from "@/lib/orderThumbTypes";
import type { OrderStatus } from "@/lib/format";

/**
 * The Orders board (decision 214): one column per status, a card per order. Each card shows how long the order has taken against
 * how long this supplier's delivered orders usually take, and where it is projected to end. Selecting a card opens that order's
 * details in a drawer (a bottom sheet on a phone) with a link to the full order page.
 */
export type BoardOrder = {
  id: string; number: string; status: OrderStatus; supplier: string; orderDate: string; deliveredOn: string | null;
  trackingUrl: string | null; docs: number; pace: Pace; grand: number; paid: number; net: number; freightUnrecorded: boolean;
  items: { name: string; sku: string; qty: number; unit_cost: number }[]; thumbs: OrderThumbs | null;
};
export type BoardColumn = { key: string; label: string; hint?: string; orders: BoardOrder[]; more?: { href: string; label: string } };

export function PaceBar({ p, big }: { p: Pace; big?: boolean }) {
  if (p.state === "not_started" || p.state === "no_basis") {
    return <div className={`kbar none${big ? " big" : ""}`} aria-hidden="true"><i style={{ width: 0 }} /></div>;
  }
  return (
    <div className={`kbar ${p.state}${big ? " big" : ""}`} role="img" aria-label={paceLine(p)}>
      <i style={{ width: `${p.pct}%` }} />
    </div>
  );
}

function Card({ o, selected, onSelect, cur }: { o: BoardOrder; selected: boolean; onSelect: () => void; cur: string }) {
  const p = o.pace;
  const open = o.status !== "delivered" && o.status !== "canceled";
  return (
    <button type="button" className={`kcard${selected ? " on" : ""}`} aria-pressed={selected} onClick={onSelect}>
      <span className="ktop">
        <b className="mono">{o.number}</b>
        {p.elapsed !== null && <span className={`kday ${p.state}`}>{open ? `Day ${p.elapsed}` : `${p.elapsed} days`}</span>}
      </span>
      <span className="ksup"><Avatar name={o.supplier} /><span>{o.supplier}</span></span>
      <PaceBar p={p} />
      <span className="kline">{paceLine(p)}</span>
      {open && p.projectedEnd && <span className="kend">Projected end <b>{fmtDate(p.projectedEnd)}</b></span>}
      {open && !p.projectedEnd && p.plannedEnd && <span className="kend">Supplier estimate <b>{fmtDate(p.plannedEnd)}</b></span>}
      {o.status === "delivered" && o.deliveredOn && <span className="kend">Delivered <b>{fmtDate(o.deliveredOn)}</b></span>}
      <span className="kfoot"><span>{o.items.length} product{o.items.length === 1 ? "" : "s"}</span><b>{money(o.grand, cur)}</b></span>
    </button>
  );
}

export function OrderBoard({ columns, currency }: { columns: BoardColumn[]; currency: string }) {
  const [sel, setSel] = useState<string | null>(null);
  const all = columns.flatMap((c) => c.orders);
  const o = all.find((x) => x.id === sel) ?? null;
  return (
    <>
      <div className="kanban" role="group" aria-label="Orders by status">
        {columns.map((c) => (
          <section className="kcol" key={c.key} aria-label={c.label}>
            <header className="khead"><h3>{c.label}</h3><span className="kcount">{c.orders.length}</span>{c.hint && <small className="muted">{c.hint}</small>}</header>
            <div className="klist">
              {c.orders.length === 0 && <div className="kempty">Nothing here</div>}
              {c.orders.map((x) => <Card key={x.id} o={x} cur={currency} selected={x.id === sel} onSelect={() => setSel(x.id === sel ? null : x.id)} />)}
              {c.more && <Link className="kmore" href={c.more.href}>{c.more.label}</Link>}
            </div>
          </section>
        ))}
      </div>
      <Sheet open={!!o} onClose={() => setSel(null)} heading={o?.number ?? ""} subtitle={o ? <>{o.supplier} · <StatusChip status={o.status} /></> : undefined}
        footer={o ? <Link className="btn primary" href={`/orders/${o.id}`}>Open full order</Link> : undefined}>
        {o && <Detail o={o} cur={currency} />}
      </Sheet>
    </>
  );
}

function Detail({ o, cur }: { o: BoardOrder; cur: string }) {
  const p = o.pace;
  const open = o.status !== "delivered" && o.status !== "canceled";
  return (
    <div className="kdetail">
      <section>
        <h4>{open ? "How long it has taken" : "How long it took"}</h4>
        <PaceBar p={p} big />
        <p className="kline">{paceLine(p)}</p>
        <dl className="kv">
          {p.elapsed !== null && <><dt>{open ? "So far" : "Total"}</dt><dd>{p.elapsed} day{p.elapsed === 1 ? "" : "s"}</dd></>}
          {p.expected !== null && <><dt>{p.basis === "planned" ? "Estimated total" : "Typical total"}</dt><dd>{p.expected} days</dd></>}
          {open && p.projectedEnd && <><dt>Projected end</dt><dd>{fmtDate(p.projectedEnd)}</dd></>}
          {open && p.plannedEnd && <><dt>Supplier estimate</dt><dd>{fmtDate(p.plannedEnd)}</dd></>}
          {o.deliveredOn && <><dt>Delivered</dt><dd>{fmtDate(o.deliveredOn)}</dd></>}
          <dt>Ordered</dt><dd>{fmtDate(o.orderDate)}</dd>
        </dl>
        {basisNote(p) && <p className="muted small">{basisNote(p)}</p>}
      </section>
      <section>
        <h4>Products</h4>
        {o.thumbs && <OrderThumbStrip thumbs={o.thumbs} orderNumber={o.number} href={`/orders/${o.id}`} />}
        <ul className="kitems">
          {o.items.map((it, i) => <li key={i}><span><b>{it.name}</b><small className="mono muted">{it.sku}</small></span><span className="muted">{it.qty} × {money(it.unit_cost, cur)}</span></li>)}
          {o.items.length === 0 && <li className="muted">No products on this order yet.</li>}
        </ul>
      </section>
      <section>
        <h4>Money</h4>
        <dl className="kv">
          <dt>Grand total</dt><dd>{money(o.grand, cur)}</dd>
          <dt>Paid</dt><dd>{money(o.paid, cur)}</dd>
          <dt>{o.net < 0 ? "Credit" : "Balance"}</dt><dd>{money(Math.abs(o.net), cur)}</dd>
        </dl>
        {o.freightUnrecorded && <p className="muted small">Freight has not been recorded yet.</p>}
      </section>
      <section>
        <h4>Shipping and files</h4>
        <p>{o.docs} document{o.docs === 1 ? "" : "s"} attached{o.trackingUrl ? <> · <a href={o.trackingUrl} target="_blank" rel="noopener noreferrer">Track shipment</a></> : " · no tracking link yet"}</p>
      </section>
    </div>
  );
}
