import Link from "next/link";
import { Chip } from "@/components/Chip";
import { InventoryTabs } from "@/components/InventoryTabs";
import { requireWorkspace } from "@/lib/workspace";
import { fmtDate } from "@/lib/format";
import { redirect } from "next/navigation";
import { Pagination } from "@/components/Pagination";
import { chunk, pagingHref, parsePaging } from "@/lib/paging";

export const dynamic = "force-dynamic";

type Summary = { receipt_id: string; receipt_number: string; order_id: string; created_at: string; product_count: number; total_cartons: number; photos_missing: number };

export default async function ReceivedPage({ searchParams }: { searchParams: Promise<{ page?: string; pp?: string }> }) {
  const sp = await searchParams;
  const { page: pageNo, pageSize, offset } = parsePaging(sp);
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const sumRes = await supabase.from("inventory_receipt_summaries").select("receipt_id, receipt_number, order_id, created_at, product_count, total_cartons, photos_missing", { count: "exact" }).eq("workspace_id", ws).order("created_at", { ascending: false }).order("receipt_id").range(offset, offset + pageSize - 1);
  if (sumRes.error) throw new Error(`Inventory is not set up in the database yet (${sumRes.error.message}). Apply the inventory migration.`);
  const receipts = (sumRes.data ?? []) as Summary[];
  const total = sumRes.count ?? receipts.length;
  if (receipts.length === 0 && pageNo > 1) redirect(pagingHref("/inventory/received", {}, 1, pageSize));
  const orderIds = [...new Set(receipts.map((r) => r.order_id))];
  const orderRes = await Promise.all(chunk(orderIds, 50).map((c) => supabase.from("orders").select("id, order_number").eq("workspace_id", ws).in("id", c)));
  const orderNo = new Map<string, string>(orderRes.flatMap((r) => (r.data ?? []) as { id: string; order_number: string }[]).map((o): [string, string] => [o.id, o.order_number]));

  return (
    <div className="listpage">
      <div className="pagehead">
        <div>
          <h1>Inventory</h1>
          <p className="muted">Received deliveries</p>
        </div>
      </div>
      <InventoryTabs active="received" />
      {receipts.length === 0 ? (
        <div className="empty">Nothing received yet. Open a delivered order and choose Receive Inventory.</div>
      ) : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Receipt</th><th>Received</th><th>Order</th><th className="num">Products</th><th className="num">Cartons</th><th>Photos</th></tr></thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.receipt_id}>
                  <td><Link href={`/inventory/receipts/${r.receipt_id}`} className="mono"><b>{r.receipt_number}</b></Link></td>
                  <td>{fmtDate(r.created_at)}</td>
                  <td><Link href={`/orders/${r.order_id}`} className="mono">{orderNo.get(r.order_id) ?? "—"}</Link></td>
                  <td className="num">{r.product_count}</td>
                  <td className="num"><b>{r.total_cartons}</b></td>
                  <td>{r.photos_missing > 0 ? <Chip tone="warn">{r.photos_missing} missing</Chip> : <Chip tone="good">Complete</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {receipts.length > 0 && <Pagination base="/inventory/received" params={{}} page={pageNo} pageSize={pageSize} total={total} noun="receipts" />}
    </div>
  );
}
