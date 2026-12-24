"use client";

import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { ArrowUpRight, Button } from "@/components/Button";
import { StatusChip } from "@/components/Chip";
import { FreightIcon } from "@/components/FreightIcon";
import { PreviewHost } from "@/components/PreviewHost";
import { PaneName, PaneTable, type PaneModel } from "@/components/SidePane";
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
    chip: <StatusChip status={d.status as OrderStatus} />,
    kind: "order",
    title: d.number,
    meta: <>{d.supplier} · ordered {fmtDate(d.orderDate)}</>,
    actions: <>
      <Link className="btn primary" href={`/orders/${id}`}>View full details</Link>
      {d.trackingUrl
        ? <Button href={d.trackingUrl} external icon={<ArrowUpRight />} aria-label={`Track ${d.number} (opens in a new tab)`}>Track</Button>
        : <Button href="#" disabled icon={<ArrowUpRight />} tip="Add a tracking URL on the order page" aria-label={`Track ${d.number} (no tracking URL yet)`}>Track</Button>}
    </>,
    stats: [
      { label: "Total", value: <span className="amt">{cur(d.total)}{d.freight === "unrecorded" && !canceled && <FreightIcon />}</span> },
      { label: "Balance", value: canceled ? "—" : d.balance < 0 ? `${cur(-d.balance)} credit` : d.balance === 0 ? "Paid in full" : cur(d.balance), tone: canceled ? undefined : d.balance > 0 ? "bad" : "good" },
      { label: done ? "Delivered" : "Est. completion", value: <span style={{ fontSize: 17 }}>{done ? (d.deliveredOn ? fmtDate(d.deliveredOn) : "—") : d.estimatedOn ? fmtDate(d.estimatedOn) : "—"}</span> },
      { label: "Products", value: d.lineCount },
    ],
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
