"use client";

import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Chip, StatusChip, type ChipTone } from "@/components/Chip";
import { PreviewHost } from "@/components/PreviewHost";
import type { PaneModel } from "@/components/SidePane";
import { RowCard, RowCardList } from "@/components/RowCard";
import { OrderFigure } from "@/components/OrderFigure";
import { quickViewProduct } from "@/app/(app)/catalogue/quick-view-actions";
import { fmtDate, type OrderStatus } from "@/lib/format";
import type { QuickViewData } from "@/lib/quickView";

const STOCK: Record<string, { label: string; tone: ChipTone }> = {
  none: { label: "No stock recorded", tone: "neutral" }, out: { label: "Out of stock · reorder", tone: "bad" },
  reorder: { label: "Reorder", tone: "bad" }, ok: { label: "In stock", tone: "good" },
};
/** The stock chip: a low product that is already on an order reads "On order" or "Arriving" and links to that order (no number on the chip). */
function stockChip(st: NonNullable<QuickViewData["stock"]>): { label: string; tone: ChipTone; href?: string } {
  const base = STOCK[st.status] ?? STOCK.none;
  if (!st.onOrder) return base;
  const word = st.onOrder.shipped ? "Arriving" : st.onOrder.late ? "On order, late" : "On order";
  const href = `/orders/${st.onOrder.orderId}`;
  return st.status === "out" ? { label: `Out of stock · ${word.toLowerCase()}`, tone: "bad", href } : { label: word, tone: st.onOrder.late ? "bad" : "info", href };
}

/** The Catalogue's preview (decisions 89, 155, 257): describes a product to the shared side pane. */
function buildProduct(d: QuickViewData, id: string): PaneModel {
  const money = (n: number, digits = 2) => new Intl.NumberFormat("en-US", { style: "currency", currency: d.currency ?? "USD", minimumFractionDigits: 2, maximumFractionDigits: digits }).format(n);
  const chip = d.stock ? stockChip(d.stock) : null;
  const low = d.stock?.status === "reorder" || d.stock?.status === "out";
  return {
    crumbs: [d.category, d.subcategory].filter((x): x is string => !!x),
    code: d.sku,
    // eslint-disable-next-line @next/next/no-img-element
    image: d.imageUrl ? <img src={d.imageUrl} alt={d.name} /> : <Avatar name={d.name} />,
    chip: chip ? (chip.href ? <Link href={chip.href} className="onorderchip"><Chip tone={chip.tone}>{chip.label}</Chip></Link> : <Chip tone={chip.tone}>{chip.label}</Chip>) : undefined,
    title: d.name,
    meta: <>{d.sku}{d.gtin ? ` · ${d.gtin}` : ""}</>,
    actions: <>
      <Link className="btn primary" href={`/catalogue/${id}`}>View full details</Link>
      <Link className="btn" href={`/orders/new?product=${id}`}>New order</Link>
    </>,
    tags: d.categories.length === 0 ? <Chip>No category</Chip> : d.categories.map((c) => <Chip key={c}>{c}</Chip>),
    stats: [
      { label: "MSRP", value: d.msrp === null ? "—" : money(d.msrp) },
      { label: "Margin", value: d.margin.pct === null ? "—" : `${d.margin.pct.toFixed(1)}%` },
      { label: "In stock", value: d.stock ? `${d.stock.cartons} ${d.stock.cartons === 1 ? "carton" : "cartons"}` : "—", tone: low ? "bad" : undefined },
      { label: "Orders", value: d.orderCount },
      ...(d.size ? [{ label: "Size", value: <span style={{ fontSize: 15 }}>{d.size}</span> }] : []),
    ],
    sections: [
      {
        title: "Supplier prices",
        empty: { text: "No supplier prices yet.", action: <Link className="btn" href={`/catalogue/${id}`}>Add a price</Link> },
        children: d.prices.length === 0 ? undefined : (
          <RowCardList>
            {d.prices.map((x, i) => (
              <RowCard key={i} leading={<Avatar name={x.supplier} />} lead={x.supplier} badge={x.margin ? <Chip tone="good">Used for margin</Chip> : undefined}
                meta={d.msrp && d.msrp > 0 ? <>margin {(((d.msrp - x.cost) / d.msrp) * 100).toFixed(1)}% at {money(d.msrp)}</> : undefined}
                figure={<OrderFigure big={money(x.cost, x.cost * 100 === Math.round(x.cost * 100) ? 2 : 4)} label="unit cost" />} />
            ))}
          </RowCardList>
        ),
      },
      {
        title: "Recent orders",
        empty: { text: "This product has not been ordered yet.", action: <Link className="btn" href={`/orders/new?product=${id}`}>New order</Link> },
        children: d.orders.length === 0 ? undefined : (
          <>
            <RowCardList>
              {d.orders.map((o) => (
                <RowCard key={o.id} href={`/orders/${o.id}`} leading={<Avatar name={o.supplier} />} mono lead={o.number} badge={<StatusChip status={o.status as OrderStatus} />} meta={<>{o.supplier} · {fmtDate(o.date)} · {money(o.unitCost, 4)} each</>}
                  figure={<OrderFigure big={o.qty.toLocaleString("en-US")} label="QTY" />} />
              ))}
            </RowCardList>
            {d.orderCount > d.orders.length && <p className="muted small" style={{ margin: "6px 0 0" }}>Showing the latest {d.orders.length} of {d.orderCount} orders.</p>}
          </>
        ),
      },
    ],
    notes: d.margin.cost !== null
      ? `${d.notes ? `${d.notes}\n\n` : ""}Margin uses a cost of ${money(d.margin.cost, 4)}${d.margin.source === "order" && d.margin.orderNumber ? ` from your latest order, ${d.margin.orderNumber}` : d.margin.source === "supplier" ? " from the supplier price marked for margin" : ""}.`
      : d.notes,
  };
}

export function ProductQuickView() {
  return <PreviewHost root="Catalogue" noun="product" load={quickViewProduct} build={buildProduct} />;
}
