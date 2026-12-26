"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { StatusChip } from "@/components/Chip";
import { Sheet } from "@/components/Sheet";
import { OrderThumbStrip } from "@/components/OrderThumbStrip";
import { STATUSES, STATUS_LABEL, fmtDate, money } from "@/lib/format";
import { OrderStatusSelect } from "@/components/OrderStatusSelect";
import { useToast } from "@/components/Toast";
import { changeOrderStatus } from "@/app/(app)/orders/actions";
import { ReadyPrompt, StartOverPrompt } from "@/components/ReadyPrompt";
import { searchAttrs } from "@/lib/liveSearch";
import { basisNote, paceLine, type ArrivalShift, type Pace } from "@/lib/orderBoard";
import { ShiftMark } from "@/components/ShiftMark";
import { orderTimeline } from "@/lib/orderTimeline";
import type { OrderThumbs } from "@/lib/orderThumbTypes";
import type { OrderStatus } from "@/lib/format";

/**
 * The Orders board (decision 214): one column per status, a card per order. Each card shows how long the order has taken against
 * how long this supplier's delivered orders usually take, and where it is projected to end. Selecting a card opens that order's
 * details in a drawer (a bottom sheet on a phone) with a link to the full order page. Dragging a card to another column changes the
 * order's status at once (the drawer's status menu does the same where dragging is not possible: a phone, the keyboard).
 * The search box above the board filters the cards as you type.
 */
export type BoardOrder = {
  id: string; number: string; status: OrderStatus; supplier: string; orderDate: string; /** First day of the cycle clock (the order date, or when it left Pending). */ start: string; deliveredOn: string | null;
  trackingUrl: string | null; docs: number; pace: Pace; shift?: ArrivalShift | null; grand: number; paid: number; net: number; freightUnrecorded: boolean;
  items: { name: string; sku: string; qty: number; unit_cost: number }[]; thumbs: OrderThumbs | null;
  /** What the search box looks at (order number, supplier, status, date, products), lower case. */
  hay: string;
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

function Card({ o, selected, onSelect, onDragStart, onDragEnd, dragging, cur, q }: {
  o: BoardOrder; selected: boolean; onSelect: () => void; onDragStart: () => void; onDragEnd: () => void; dragging: boolean; cur: string; q: string;
}) {
  const tl = orderTimeline(o.status, o.pace, o.deliveredOn);
  return (
    <div
      role="button" tabIndex={0} aria-pressed={selected} aria-label={`${o.number}, ${o.supplier}. Select for details, or drag to another column to change its status.`}
      className={`kcard${selected ? " on" : ""}${dragging ? " dragging" : ""}`} draggable
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } }}
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", o.id); e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
      onDragEnd={onDragEnd}
      {...searchAttrs(o.hay, q)}
    >
      <span className="ktop">
        <b className="mono">{o.number}</b>
        <span className="muted small">{fmtDate(o.orderDate)}</span>
      </span>
      <span className="ksup muted small">{o.supplier}</span>
      <span className="otl">
        <span className="small muted">{tl.label}</span>
        <span><b className="otdate">{tl.date ? fmtDate(tl.date) : "—"}</b><ShiftMark shift={o.shift ?? null} focusable={false} /></span>
        <span className={`otbar ${tl.tone}`} role="img" aria-label={`${tl.left}${tl.right ? ", " + tl.right : ""}`}>{tl.pct > 0 && <i style={{ width: `${tl.pct}%` }} />}{tl.marker !== null && <u style={{ left: `${tl.marker}%` }} />}</span>
        <span className="otnote small muted"><span>{tl.left}</span><span>{tl.right}</span></span>
      </span>
      <OrderThumbStrip thumbs={o.thumbs ?? undefined} orderNumber={o.number} href={`/orders/${o.id}`} />
      <span className="kfoot"><b>{money(o.grand, cur)}</b>{o.status === "canceled" ? null : o.net < 0 ? <span className="pass">{money(Math.abs(o.net), cur)} credit</span> : o.net === 0 ? <span>paid in full</span> : <span className="due">{money(o.net, cur)} due</span>}</span>
    </div>
  );
}

export function OrderBoard({ columns, currency, query = "" }: { columns: BoardColumn[]; currency: string; query?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [cols, setCols] = useState(columns);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [, start] = useTransition();
  // After a save the page is read again; its columns replace the ones moved by hand here.
  useEffect(() => setCols(columns), [columns]);

  const all = cols.flatMap((c) => c.orders);
  const o = all.find((x) => x.id === sel) ?? null;

  const [asking, setAsking] = useState<{ id: string; to: string } | null>(null);

  const [restarting, setRestarting] = useState<{ id: string; to: string } | null>(null);
  function move(id: string, to: string, stillReady?: boolean, startOver?: boolean) {
    const before = cols;
    const from = before.find((c) => c.orders.some((x) => x.id === id));
    const order = from?.orders.find((x) => x.id === id);
    if (!from || !order || from.key === to || !before.some((c) => c.key === to)) return;
    setCols(before.map((c) => c.key === from.key ? { ...c, orders: c.orders.filter((x) => x.id !== id) } : c.key === to ? { ...c, orders: [{ ...order, status: to as BoardOrder["status"] }, ...c.orders] } : c));
    start(async () => {
      let res: { ok: true } | { ok: false; error: string; askReady?: boolean; askStartOver?: boolean };
      try { res = await changeOrderStatus(id, to, stillReady, startOver); } catch { res = { ok: false, error: "The status could not be changed. Check your connection and try again." }; }
      if (!res.ok && res.askReady) { setCols(before); setAsking({ id, to }); return; }
      if (!res.ok && res.askStartOver) { setCols(before); setRestarting({ id, to }); return; }
      if (!res.ok) { setCols(before); toast(res.error, { kind: "error", persistent: true }); return; }
      toast(`${order.number} moved to ${STATUS_LABEL[to as BoardOrder["status"]]}`);
      router.refresh();
    });
  }

  return (
    <>
      <div className="kanban" role="group" aria-label="Orders by status">
        {cols.map((c) => (
          <section
            className={`kcol${over === c.key && drag ? " drop" : ""}`} key={c.key} aria-label={c.label}
            onDragOver={(e) => { if (drag) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== c.key) setOver(c.key); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((v) => (v === c.key ? null : v)); }}
            onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || drag; setDrag(null); setOver(null); if (id) move(id, c.key); }}
          >
            <header className="khead"><h3>{c.label}</h3><span className="kcount">{c.orders.length}</span>{c.hint && <small className="muted">{c.hint}</small>}</header>
            <div className="klist">
              {c.orders.length === 0 && <div className="kempty">{drag ? "Drop here" : "Nothing here"}</div>}
              {c.orders.map((x) => (
                <Card key={x.id} o={x} cur={currency} q={query} selected={x.id === sel} dragging={x.id === drag}
                  onSelect={() => setSel(x.id === sel ? null : x.id)} onDragStart={() => setDrag(x.id)} onDragEnd={() => { setDrag(null); setOver(null); }} />
              ))}
              {c.more && <Link className="kmore" href={c.more.href}>{c.more.label}</Link>}
            </div>
          </section>
        ))}
      </div>
      <OrderDrawer o={o} cur={currency} onClose={() => setSel(null)} />
      <StartOverPrompt open={!!restarting} onCancel={() => setRestarting(null)} onConfirm={() => { const a = restarting; setRestarting(null); if (a) move(a.id, a.to, undefined, true); }} />
      <ReadyPrompt open={!!asking} onCancel={() => setAsking(null)} onAnswer={(still) => { const a = asking; setAsking(null); if (a) move(a.id, a.to, still); }} />
    </>
  );
}

const STATUS_OPTIONS = STATUSES.map((v) => ({ value: v, label: STATUS_LABEL[v] }));

/** The drawer that opens when an order is selected on the board or the Gantt chart (decision 214, 215). */
export function OrderDrawer({ o, cur, onClose }: { o: BoardOrder | null; cur: string; onClose: () => void }) {
  return (
    <Sheet open={!!o} onClose={onClose} heading={o?.number ?? ""} subtitle={o ? <>{o.supplier} · <StatusChip status={o.status} /></> : undefined}
      footer={o ? <Link className="btn primary" href={`/orders/${o.id}`}>Open full order</Link> : undefined}>
      {o && <><div style={{ marginBottom: 16 }}><OrderStatusSelect key={`${o.id}-${o.status}`} orderId={o.id} status={o.status} options={STATUS_OPTIONS} /></div><Detail o={o} cur={cur} /></>}
    </Sheet>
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
          {p.expected !== null && <><dt>{p.basis === "supplier" || p.basis === "workspace" ? "Typical total" : "Estimated total"}</dt><dd>{p.expected} days</dd></>}
          {open && (p.arrival ?? p.projectedEnd) && <><dt>Projected end</dt><dd>{fmtDate((p.arrival ?? p.projectedEnd) as string)}</dd></>}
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
