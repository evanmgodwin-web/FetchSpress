"use client";

import { Sheet } from "@/components/Sheet";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Chip, StatusChip, type ChipTone } from "@/components/Chip";
import { quickViewProduct } from "@/app/(app)/catalogue/quick-view-actions";
import { fmtDate, type OrderStatus } from "@/lib/format";
import type { QuickViewData } from "@/lib/quickView";

const STOCK: Record<string, { label: string; tone: ChipTone }> = {
  none: { label: "No stock recorded", tone: "neutral" }, out: { label: "Out of stock · reorder", tone: "bad" },
  reorder: { label: "Reorder", tone: "bad" }, ok: { label: "In stock", tone: "good" },
};
/** The stock chip: a low product that is already on an order reads "On order · PO-…" instead of Reorder. */
function stockChip(st: NonNullable<QuickViewData["stock"]>): { label: string; tone: ChipTone } {
  const base = STOCK[st.status] ?? STOCK.none;
  if (!st.onOrder) return base;
  const word = st.onOrder.shipped ? "arriving" : st.onOrder.late ? "on order, late" : "on order";
  return st.status === "out" ? { label: `Out of stock · ${word} · ${st.onOrder.number}`, tone: "bad" } : { label: `${word[0].toUpperCase()}${word.slice(1)} · ${st.onOrder.number}`, tone: st.onOrder.late ? "bad" : "info" };
}
const IGNORE = "a, button, input, select, textarea, label, summary, [data-qv-ignore]";

/**
 * Quick view for products (decisions 89, 155). Any element on the page marked data-qv="<product id>" opens the preview when
 * clicked (or when Enter or Space is pressed on it); links and buttons inside it keep doing their own thing, so the product
 * name still goes straight to the full page. On a wide screen the list slides over into a narrow scrolling column of
 * preview rows and the details show to the right (a docked panel); on a narrower screen it is the shared Sheet (side drawer
 * or bottom sheet). Either way there is a "View full details" button.
 */
const WIDE = "(min-width:1100px)";
export function ProductQuickView() {
  const [id, setId] = useState<string | null>(null);
  const [data, setData] = useState<QuickViewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, QuickViewData>());
  const opener = useRef<HTMLElement | null>(null);
  const seq = useRef(0);
  const [wide, setWide] = useState(false);
  const idRef = useRef<string | null>(null);
  const wideRef = useRef(false);
  // Closing on a wide screen slides the panel out first (decision 160); the product stays "open" until that finishes.
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const leaveTimer = useRef<number | undefined>(undefined);
  idRef.current = id; wideRef.current = wide; leavingRef.current = leaving;
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const sync = () => setWide(mq.matches);
    sync(); mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const open = useCallback((productId: string, from: HTMLElement | null) => {
    opener.current = from;
    window.clearTimeout(leaveTimer.current); setLeaving(false); // opening again while it is sliding out brings it back
    setError(null);
    setData(cache.current.get(productId) ?? null); // show what we already know while the latest loads
    setId(productId);
    const mine = ++seq.current;
    quickViewProduct(productId).then((res) => {
      if (mine !== seq.current) return; // a newer product was opened since
      if (res.ok) { cache.current.set(productId, res.data); setData(res.data); } else setError(res.error);
    }).catch(() => { if (mine === seq.current) setError("This could not be loaded. Check your connection and try again."); });
  }, []);

  const finish = useCallback(() => {
    seq.current++;
    setLeaving(false); setId(null); setData(null); setError(null);
    opener.current?.focus();
  }, []);
  const close = useCallback(() => {
    if (!idRef.current || leavingRef.current) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!wideRef.current || calm) { finish(); return; }
    setLeaving(true);
    leaveTimer.current = window.setTimeout(finish, 220);
  }, [finish]);

  useEffect(() => {
    const target = (e: Event): HTMLElement | null => {
      const t = e.target as HTMLElement | null;
      const host = t?.closest<HTMLElement>("[data-qv]") ?? null;
      if (!host || !host.dataset.qv) return null;
      const inner = t?.closest(IGNORE);
      return inner && host.contains(inner) && inner !== host ? null : host;
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const host = target(e);
      if (host) open(host.dataset.qv as string, host);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && e.target instanceof HTMLElement && e.target.dataset.qv) {
        e.preventDefault();
        open(e.target.dataset.qv, e.target);
        return;
      }
      if (!idRef.current || !wideRef.current || leavingRef.current || document.querySelector("dialog[open]")) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select") || t.isContentEditable)) return;
      if (e.key === "Escape") { close(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        // Up and down move through the products in the narrow list while the details are showing.
        const items = Array.from(document.querySelectorAll<HTMLElement>(".qvlist [data-qv]")).filter((el) => !el.hasAttribute("data-hide"));
        const at = items.findIndex((el) => el.dataset.qv === idRef.current);
        const next = items[at + (e.key === "ArrowDown" ? 1 : -1)];
        if (next && at >= 0) { e.preventDefault(); open(next.dataset.qv as string, next); next.scrollIntoView({ block: "nearest" }); }
      }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onClick); document.removeEventListener("keydown", onKey); };
  }, [open, close]);

  // On a wide screen the page switches to the split layout while a product is open (the list narrows, this panel docks at the right).
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".listpage");
    const split = wide && !!id;
    root?.classList.toggle("qvsplit", split);
    document.querySelectorAll<HTMLElement>("[data-qv]").forEach((el) => { if (split && el.dataset.qv === id) el.setAttribute("data-qv-on", ""); else el.removeAttribute("data-qv-on"); });
    return () => { root?.classList.remove("qvsplit"); };
  }, [id, wide]);

  if (!id) return null;
  const money = (n: number, digits = 2) => new Intl.NumberFormat("en-US", { style: "currency", currency: data?.currency ?? "USD", minimumFractionDigits: 2, maximumFractionDigits: digits }).format(n);

  const bodyFor = (docked: boolean) => (
    <>
          {error && <p className="alert" role="alert">{error} <button type="button" className="linkbtn" onClick={() => open(id, opener.current)}>Try again</button></p>}
          {!data && !error && <p className="muted" role="status">Loading…</p>}
          {data && (
            <div className="stack" style={{ gap: 16 }}>
              {!docked && <div className="qvimg">
                {data.imageUrl /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={data.imageUrl} alt={data.name} /> : <div className="noimg"><Avatar name={data.name} /><span>No product image yet</span></div>}
              </div>}
              <div className="tags">
                {data.categories.length === 0 ? <Chip>No category</Chip> : data.categories.map((c) => <Chip key={c}>{c}</Chip>)}
                {!docked && data.stock && <Chip tone={stockChip(data.stock).tone}>{stockChip(data.stock).label}</Chip>}
              </div>
              <div className="pfoot">
                <div><span>MSRP</span><b>{data.msrp === null ? "—" : money(data.msrp)}</b></div>
                <div><span>Margin</span><b>{data.margin.pct === null ? "—" : `${data.margin.pct.toFixed(1)}%`}</b></div>
                <div><span>Cartons</span><b>{data.stock ? data.stock.cartons : "—"}</b></div>
              </div>
              {data.margin.cost !== null && (
                <p className="muted small" style={{ margin: 0 }}>
                  Margin uses a cost of {money(data.margin.cost, 4)}{data.margin.source === "order" && data.margin.orderNumber ? ` from your latest order, ${data.margin.orderNumber}` : data.margin.source === "supplier" ? " from the supplier price marked for margin" : ""}.
                </p>
              )}
              {data.size && <div><div className="small muted">Size</div><div>{data.size}</div></div>}

              <section>
                <h4 style={{ margin: "0 0 6px" }}>Supplier prices</h4>
                {data.prices.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No supplier prices yet.</p> : (
                  <ul className="plain">
                    {data.prices.map((x, i) => (
                      <li key={i}><span>{x.supplier}{x.margin && <Chip tone="good" style={{ marginLeft: 8 }}>Used for margin</Chip>}</span><b className="mono">{money(x.cost, 4)}</b></li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h4 style={{ margin: "0 0 6px" }}>Recent orders</h4>
                {data.orders.length === 0 ? <p className="muted small" style={{ margin: 0 }}>This product has not been ordered yet.</p> : (
                  <ul className="plain">
                    {data.orders.map((o) => (
                      <li key={o.id}>
                        <span><Link className="mono" href={`/orders/${o.id}`}>{o.number}</Link> <span className="muted small">{fmtDate(o.date)} · {o.supplier}</span><br />
                          <span className="small">{o.qty.toLocaleString("en-US")} at {money(o.unitCost, 4)}</span></span>
                        <StatusChip status={o.status as OrderStatus} />
                      </li>
                    ))}
                  </ul>
                )}
                {data.orderCount > data.orders.length && <p className="muted small" style={{ margin: "6px 0 0" }}>Showing the latest {data.orders.length} of {data.orderCount} orders.</p>}
              </section>

              {data.notes && <div><div className="small muted">Notes</div><div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{data.notes}</div></div>}
            </div>
          )}
    </>
  );

  if (wide) {
    const stock = data?.stock ? stockChip(data.stock) : null;
    return (
      <aside className="qvpanel" data-leaving={leaving ? "" : undefined} aria-label={`Preview of ${data?.name ?? "product"}`}>
        <div className="qvcrumb">
          <nav aria-label="Breadcrumb">
            <button type="button" className="linkbtn" onClick={close}>Catalogue</button>
            {data?.category && <><span aria-hidden="true">›</span><span>{data.category}</span></>}
            {data?.subcategory && <><span aria-hidden="true">›</span><span>{data.subcategory}</span></>}
            {data && <><span aria-hidden="true">›</span><b className="mono">{data.sku}</b></>}
          </nav>
          <button type="button" className="qvclose" aria-label="Close preview" onClick={close}>✕</button>
        </div>
        <div className="qvswap" key={id}>
        <div className="qvhero">
          <div className="qvhimg">{data?.imageUrl /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={data.imageUrl} alt={data.name} /> : data ? <Avatar name={data.name} /> : null}</div>
          <div className="qvhtext">
            {stock && <div><Chip tone={stock.tone}>{stock.label}</Chip></div>}
            <h2>{data?.name ?? "Product"}</h2>
            {data && <span className="mono muted small">{data.sku}{data.gtin ? ` · ${data.gtin}` : ""}</span>}
            <div className="qvpacts">
              <Link className="btn primary" href={`/catalogue/${id}`}>View full details</Link>
              <Link className="btn" href={`/orders/new?product=${id}`}>New order</Link>
            </div>
          </div>
        </div>
        {bodyFor(true)}
        </div>
      </aside>
    );
  }

  return (
    <Sheet open onClose={close} side="right" heading={data?.name ?? "Product"} subtitle={data ? <span className="mono">{data.sku}{data.gtin ? ` · ${data.gtin}` : ""}</span> : undefined}
      footer={<>
          <Link className="btn primary" href={`/catalogue/${id}`}>View full details</Link>
          <Link className="btn" href={`/orders/new?product=${id}`}>New order</Link>
          <button type="button" onClick={close}>Close</button></>}>
      {bodyFor(false)}
    </Sheet>
  );
}
