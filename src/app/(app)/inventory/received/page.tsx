import Link from "next/link";
import { InventoryTabs } from "@/components/InventoryTabs";
import { requireWorkspace } from "@/lib/workspace";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Summary = { receipt_id: string; receipt_number: string; order_id: string; created_at: string; product_count: number; total_cartons: number; photos_missing: number };

export default async function ReceivedPage() {
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const [sumRes, ordersRes] = await Promise.all([
    supabase.from("inventory_receipt_summaries").select("receipt_id, receipt_number, order_id, created_at, product_count, total_cartons, photos_missing").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(500),
    supabase.from("orders").select("id, order_number, supplier_id").eq("workspace_id", ws).limit(1000),
  ]);
  if (sumRes.error) throw new Error(`Inventory is not set up in the database yet (${sumRes.error.message}). Apply the inventory migration.`);
  const receipts = (sumRes.data ?? []) as Summary[];
  const orderNo = new Map<string, string>(((ordersRes.data ?? []) as { id: string; order_number: string }[]).map((o): [string, string] => [o.id, o.order_number]));

  return (
    <>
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
                  <td>{r.photos_missing > 0 ? <span className="tag warn">{r.photos_missing} missing</span> : <span className="tag ok">Complete</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
