"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Chip, StatusChip, type ChipTone } from "@/components/Chip";
import { quickViewProduct } from "@/app/(app)/catalogue/quick-view-actions";
import { fmtDate, type OrderStatus } from "@/lib/format";
import type { QuickViewData } from "@/lib/quickView";

const STOCK: Record<string, { label: string; tone: ChipTone }> = {
  none: { label: "No stock recorded", tone: "neutral" }, out: { label: "Out of stock · reorder", tone: "bad" },
  reorder: { label: "Reorder · 1 carton left", tone: "bad" }, ok: { label: "In stock", tone: "good" },
};
const IGNORE = "a, button, input, select, textarea, label, summary, [data-qv-ignore]";

/**
 * Quick view for products (decision 89). Any element on the page marked data-qv="<product id>" opens a slide-out drawer
 * when clicked (or when Enter or Space is pressed on it); links and buttons inside it keep doing their own thing, so the
 * product name still goes straight to the full page. The drawer has its own "View full details" button.
 */
export function ProductQuickView() {
  const [id, setId] = useState<string | null>(null);
  const [data, setData] = useState<QuickViewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, QuickViewData>());
  const opener = useRef<HTMLElement | null>(null);
  const seq = useRef(0);

  const open = useCallback((productId: string, from: HTMLElement | null) => {
    opener.current = from;
    setError(null);
    setData(cache.current.get(productId) ?? null); // show what we already know while the latest loads
    setId(productId);
    const mine = ++seq.current;
    quickViewProduct(productId).then((res) => {
      if (mine !== seq.current) return; // a newer product was opened since
      if (res.ok) { cache.current.set(productId, res.data); setData(res.data); } else setError(res.error);
    }).catch(() => { if (mine === seq.current) setError("This could not be loaded. Check your connection and try again."); });
  }, []);

  const close = useCallback(() => {
    seq.current++;
    setId(null); setData(null); setError(null);
    opener.current?.focus();
  }, []);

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
      }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onClick); document.removeEventListener("keydown", onKey); };
  }, [open]);

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [id, close]);

  if (!id) return null;
  const money = (n: number, digits = 2) => new Intl.NumberFormat("en-US", { style: "currency", currency: data?.currency ?? "USD", minimumFractionDigits: 2, maximumFractionDigits: digits }).format(n);

  return (
    <>
      <div className="scrim" onClick={close} />
      <aside className="drawer right" role="dialog" aria-modal="true" aria-labelledby="qvTitle">
        <header>
          <div style={{ minWidth: 0 }}>
            <h3 id="qvTitle" style={{ overflowWrap: "anywhere" }}>{data?.name ?? "Product"}</h3>
            {data && <div className="mono muted small">{data.sku}{data.gtin ? ` · ${data.gtin}` : ""}</div>}
          </div>
          <button type="button" className="drawerx" aria-label="Close" autoFocus onClick={close}>✕</button>
        </header>
        <div className="drawerbody">
          {error && <p className="alert" role="alert">{error} <button type="button" className="linkbtn" onClick={() => open(id, opener.current)}>Try again</button></p>}
          {!data && !error && <p className="muted" role="status">Loading…</p>}
          {data && (
            <div className="stack" style={{ gap: 16 }}>
              <div className="qvimg">
                {data.imageUrl /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={data.imageUrl} alt={data.name} /> : <div className="noimg"><Avatar name={data.name} /><span>No product image yet</span></div>}
              </div>
              <div className="tags">
                {data.category ? <Chip>{data.category}</Chip> : <Chip>No category</Chip>}
                {data.subcategory && <Chip>{data.subcategory}</Chip>}
                {data.stock && <Chip tone={(STOCK[data.stock.status] ?? STOCK.none).tone}>{(STOCK[data.stock.status] ?? STOCK.none).label}</Chip>}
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
        </div>
        <footer className="qvfoot">
          <Link className="btn primary" href={`/catalogue/${id}`}>View full details</Link>
          <Link className="btn" href={`/orders/new?product=${id}`}>New order</Link>
          <button type="button" onClick={close}>Close</button>
        </footer>
      </aside>
    </>
  );
}
