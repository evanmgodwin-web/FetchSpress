import { StatusChip } from "@/components/Chip";
import { FreightIcon } from "@/components/FreightIcon";
import type { PaneModel, PaneStat } from "@/components/SidePane";
import { fmtDate, money, type OrderStatus } from "@/lib/format";

/** The top of an order, shared by the Orders preview and the order page (decision 274): status, number and the first stats. */
export function orderHeader(o: {
  number: string; status: string; currency: string; total: number; balance: number; freightRecorded: boolean;
  estimatedOn: string | null; deliveredOn: string | null; lineCount: number;
}): Pick<PaneModel, "kind" | "code" | "chip" | "title"> & { stats: PaneStat[] } {
  const cur = (n: number) => money(n, o.currency);
  const canceled = o.status === "canceled";
  const done = o.status === "delivered";
  const day = done ? o.deliveredOn : o.estimatedOn;
  return {
    kind: "order",
    code: o.number,
    chip: <StatusChip status={o.status as OrderStatus} />,
    title: o.number,
    stats: [
      { label: "Total", value: <span className="amt">{cur(o.total)}{!o.freightRecorded && !canceled && <FreightIcon />}</span> },
      { label: "Balance", value: canceled ? "—" : o.balance < 0 ? `${cur(-o.balance)} credit` : o.balance === 0 ? "Paid in full" : cur(o.balance), tone: canceled ? undefined : o.balance > 0 ? "bad" : "good" },
      { label: done ? "Delivered" : "Est. completion", value: <span style={{ fontSize: 17 }}>{day ? fmtDate(day) : "—"}</span> },
      { label: "Products", value: o.lineCount },
    ],
  };
}
