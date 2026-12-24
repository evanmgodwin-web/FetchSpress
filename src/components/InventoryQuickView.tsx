"use client";

import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { BreakCarton } from "@/components/BreakCarton";
import { Chip, StatusChip } from "@/components/Chip";
import { PreviewHost } from "@/components/PreviewHost";
import { PaneName, PaneTable, type PaneModel } from "@/components/SidePane";
import { quickViewInventory } from "@/app/(app)/inventory/quick-view-actions";
import { fmtDate, type OrderStatus } from "@/lib/format";
import type { CartonEvent, InventoryQuickViewData } from "@/lib/inventoryQuickView";
import { stockChip } from "@/lib/stockChip";

const WHAT: Record<CartonEvent["kind"], string> = { receive: "Received", break: "Carton opened", adjust_up: "Count corrected", adjust_down: "Count corrected" };

/** The Inventory preview (decision 264): describes a product's stock to the shared side pane. */
function buildInventory(d: InventoryQuickViewData, id: string): PaneModel {
  const chip = stockChip(d.stock);
  const low = d.stock.status === "reorder" || d.stock.status === "out";
  return {
    code: d.sku,
    // eslint-disable-next-line @next/next/no-img-element
    image: d.imageUrl ? <img src={d.imageUrl} alt={d.name} /> : <Avatar name={d.name} />,
    chip: chip.href ? <Link href={chip.href} className="onorderchip"><Chip tone={chip.tone}>{chip.label}</Chip></Link> : <Chip tone={chip.tone}>{chip.label}</Chip>,
    kind: "inventory",
    title: d.name,
    meta: d.sku,
    tags: d.categories.length === 0 ? <Chip>No category</Chip> : d.categories.map((c) => <Chip key={c}>{c}</Chip>),
    actions: <>
      <Link className="btn primary" href={`/catalogue/${id}`}>View full details</Link>
      <BreakCarton productId={id} productName={d.name} cartons={d.stock.cartons} />
    </>,
    stats: [
      { label: "In stock", value: `${d.stock.cartons} ${d.stock.cartons === 1 ? "carton" : "cartons"}`, tone: low ? "bad" : undefined },
      { label: "On the way", value: d.incoming ? `${d.incoming.toLocaleString("en-US")} pcs` : "—" },
      { label: "Opened, 30 days", value: d.opened30 },
      { label: "Last received", value: <span style={{ fontSize: 17 }}>{d.lastReceivedOn ? fmtDate(d.lastReceivedOn) : "—"}</span> },
    ],
    sections: [
      {
        id: "open",
        title: "Open orders",
        empty: { text: "No open orders include this product." },
        children: d.orders.length === 0 ? undefined : (
          <PaneTable leading cols={[{ label: "Order" }, { label: "Status", width: "112px" }, { label: "Qty", num: true, width: "56px" }]}
            rows={d.orders.map((o) => ({
              key: o.id,
              leading: <Avatar name={o.supplier} />,
              cells: [
                <PaneName key="n" mono name={o.number} sub={<>{o.supplier}{o.endsOn ? ` · ready ${fmtDate(o.endsOn)}` : ""}</>} />,
                <StatusChip key="s" status={o.status as OrderStatus} />,
                o.qty.toLocaleString("en-US"),
              ],
            }))} />
        ),
      },
      {
        id: "cartons",
        title: "Carton history",
        aside: d.historyCount > d.history.length ? <span className="muted small">latest {d.history.length} of {d.historyCount}</span> : undefined,
        empty: { text: "No cartons received or counted yet." },
        children: d.history.length === 0 ? undefined : (
          <PaneTable cols={[{ label: "What" }, { label: "Date", width: "96px" }, { label: "Change", num: true, width: "64px" }, { label: "On hand", num: true, width: "64px" }]}
            rows={d.history.map((h) => ({
              key: h.id,
              cells: [
                <PaneName key="n" name={WHAT[h.kind]} sub={h.receipt ? [h.receipt, h.order].filter(Boolean).join(" · ") : undefined} />,
                <span key="d" className="muted">{fmtDate(h.on)}</span>,
                h.change > 0 ? `+${h.change}` : `−${-h.change}`,
                h.after,
              ],
            }))} />
        ),
      },
    ],
  };
}

/** `version` is the stock on the page: when a carton is opened or a count corrected, the open preview reads the product again. */
export function InventoryQuickView({ version }: { version: string }) {
  return <PreviewHost root="Inventory" noun="product" load={quickViewInventory} build={buildInventory} version={version} />;
}
