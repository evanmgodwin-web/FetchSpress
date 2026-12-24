"use client";

import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Chip, StatusChip } from "@/components/Chip";
import { OrderFigure } from "@/components/OrderFigure";
import { PreviewHost } from "@/components/PreviewHost";
import { RowCard, RowCardList } from "@/components/RowCard";
import type { PaneModel } from "@/components/SidePane";
import { quickViewOrder } from "@/app/(app)/orders/quick-view-actions";
import { fmtDate, money, type OrderStatus } from "@/lib/format";
import type { OrderQuickViewData } from "@/lib/orderQuickView";

const PAY_LABEL: Record<string, string> = { deposit: "Deposit", balance: "Balance", shipping: "Shipping" };

/** The Orders preview (decision 258): describes an order to the shared side pane. */
function buildOrder(d: OrderQuickViewData, id: string): PaneModel {
  const cur = (n: number) => money(n, d.currency);
  const canceled = d.status === "canceled";
  const done = d.status === "delivered";
  return {
    code: d.number,
    image: <Avatar name={d.supplier} />,
    chip: <StatusChip status={d.status as OrderStatus} />,
    title: d.number,
    meta: <>{d.supplier} · ordered {fmtDate(d.orderDate)}</>,
    actions: <>
      <Link className="btn primary" href={`/orders/${id}`}>View full details</Link>
      {d.trackingUrl && <a className="btn" href={d.trackingUrl} target="_blank" rel="noopener noreferrer">Track shipment</a>}
    </>,
    stats: [
      { label: "Total", value: <>{cur(d.total)}</>, },
      { label: "Balance", value: canceled ? "—" : d.balance < 0 ? `${cur(-d.balance)} credit` : d.balance === 0 ? "Paid in full" : cur(d.balance), tone: canceled ? undefined : d.balance > 0 ? "bad" : "good" },
      { label: done ? "Delivered" : "Est. completion", value: <span style={{ fontSize: 17 }}>{done ? (d.deliveredOn ? fmtDate(d.deliveredOn) : "—") : d.estimatedOn ? fmtDate(d.estimatedOn) : "—"}</span> },
      { label: "Products", value: d.lineCount },
    ],
    tags: d.freight === "unrecorded" && !canceled ? <Chip tone="warn">Freight not recorded: total is too low</Chip> : undefined,
    sections: [
      {
        title: "Products",
        aside: d.units ? <span className="muted small">{d.units.toLocaleString("en-US")} pieces</span> : undefined,
        empty: { text: "This order has no products yet.", action: <Link className="btn" href={`/orders/${id}`}>Add products</Link> },
        children: d.lines.length === 0 ? undefined : (
          <>
            <RowCardList>
              {d.lines.map((l) => (
                <RowCard key={l.productId} href={`/catalogue/${l.productId}`}
                  // eslint-disable-next-line @next/next/no-img-element
                  leading={l.imageUrl ? <img className="thumb" src={l.imageUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={l.name} />}
                  lead={l.name} meta={<>{l.sku} · {money(l.unitCost, d.currency)} each</>}
                  figure={<OrderFigure big={l.qty.toLocaleString("en-US")} label="QTY" />} />
              ))}
            </RowCardList>
            {d.lineCount > d.lines.length && <p className="muted small" style={{ margin: "6px 0 0" }}>Showing {d.lines.length} of {d.lineCount} products.</p>}
          </>
        ),
      },
      {
        title: "Payments",
        empty: { text: "No payments recorded yet.", action: <Link className="btn" href={`/orders/${id}`}>Record payment</Link> },
        children: d.payments.length === 0 ? undefined : (
          <RowCardList>
            {d.payments.map((p) => (
              <RowCard key={p.id} lead={PAY_LABEL[p.type] ?? p.type} meta={fmtDate(p.date)} figure={<OrderFigure big={cur(p.amount)} />} />
            ))}
          </RowCardList>
        ),
      },
      {
        title: "Files",
        empty: { text: "No files attached." },
        children: d.documents.length === 0 ? undefined : (
          <RowCardList>
            {d.documents.slice(0, 5).map((n, i) => <RowCard key={i} lead={n} />)}
          </RowCardList>
        ),
      },
    ],
  };
}

export function OrderQuickView() {
  return <PreviewHost root="Orders" noun="order" load={quickViewOrder} build={buildOrder} />;
}
