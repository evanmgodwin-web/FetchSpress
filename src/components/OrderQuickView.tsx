"use client";

import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { ArrowUpRight, Button } from "@/components/Button";
import { PreviewHost } from "@/components/PreviewHost";
import { PaneName, PaneTable, type PaneModel } from "@/components/SidePane";
import { quickViewOrder } from "@/app/(app)/orders/quick-view-actions";
import { fmtDate, money } from "@/lib/format";
import { orderHeader } from "@/components/orderHeader";
import type { OrderQuickViewData } from "@/lib/orderQuickView";

const PAY_LABEL: Record<string, string> = { deposit: "Deposit", balance: "Balance", shipping: "Shipping/Freight" };

/** The Orders preview (decision 258): describes an order to the shared side pane. */
function buildOrder(d: OrderQuickViewData, id: string): PaneModel {
  const cur = (n: number) => money(n, d.currency);
  return {
    ...orderHeader({ number: d.number, status: d.status, currency: d.currency, total: d.total, balance: d.balance, freightRecorded: d.freight !== "unrecorded", estimatedOn: d.estimatedOn, deliveredOn: d.deliveredOn, lineCount: d.lineCount }),
    meta: <>{d.supplier} · ordered {fmtDate(d.orderDate)}</>,
    actions: <>
      <Link className="btn primary" href={`/orders/${id}`}>View full details</Link>
      {d.trackingUrl
        ? <Button href={d.trackingUrl} external icon={<ArrowUpRight />} aria-label={`Track ${d.number} (opens in a new tab)`}>Track</Button>
        : <Button href="#" disabled icon={<ArrowUpRight />} tip="Add a tracking URL on the order page" aria-label={`Track ${d.number} (no tracking URL yet)`}>Track</Button>}
    </>,
    sections: [
      {
        id: "products",
        title: "Products",
        aside: d.units ? <span className="muted small">{d.units.toLocaleString("en-US")} pieces</span> : undefined,
        empty: { text: "This order has no products yet." },
        children: d.lines.length === 0 ? undefined : (
          <>
            <PaneTable leading cols={[{ label: "Product" }, { label: "Qty", num: true, width: "56px" }, { label: "Unit", num: true, width: "72px" }]}
              rows={d.lines.map((l) => ({
                key: l.productId,
                // eslint-disable-next-line @next/next/no-img-element
                leading: l.imageUrl ? <img className="thumb" src={l.imageUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={l.name} />,
                cells: [<PaneName key="n" name={l.name} sub={<span className="mono">{l.sku}</span>} />, l.qty.toLocaleString("en-US"), money(l.unitCost, d.currency)],
              }))} />
            {d.lineCount > d.lines.length && <p className="muted small" style={{ margin: "6px 0 0" }}>Showing {d.lines.length} of {d.lineCount} products.</p>}
          </>
        ),
      },
      {
        id: "payments",
        title: "Payments",
        empty: { text: "No payments recorded yet." },
        children: d.payments.length === 0 ? undefined : (
          <PaneTable cols={[{ label: "Type" }, { label: "Date", width: "84px" }, { label: "Amount", num: true, width: "92px" }]}
            rows={d.payments.map((p) => ({ key: p.id, cells: [PAY_LABEL[p.type] ?? p.type, <span key="d" className="muted">{fmtDate(p.date)}</span>, cur(p.amount)] }))} />
        ),
      },
      {
        id: "files",
        title: "Files",
        empty: { text: "No files attached." },
        children: d.documents.length === 0 ? undefined : (
          <PaneTable cols={[{ label: "File" }]} rows={d.documents.slice(0, 8).map((n, i) => ({ key: String(i), cells: [<span key="f" style={{ overflowWrap: "anywhere" }}>{n}</span>] }))} />
        ),
      },
    ],
  };
}

export function OrderQuickView() {
  return <PreviewHost root="Orders" noun="order" load={quickViewOrder} build={buildOrder} />;
}
