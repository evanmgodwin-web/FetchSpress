import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/workspace";
import { UUID_RE, fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Summary = { receipt_id: string; receipt_number: string; order_id: string; created_at: string; total_cartons: number; photos_missing: number };
type Line = { id: string; product_id: string; cartons: number };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const sumRes = await supabase.from("inventory_receipt_summaries").select("receipt_id, receipt_number, order_id, created_at, total_cartons, photos_missing").eq("workspace_id", ws).eq("receipt_id", id).maybeSingle();
  const summary = sumRes.data as Summary | null;
  if (!summary) notFound();

  const [linesRes, orderRes] = await Promise.all([
    supabase.from("inventory_receipt_lines").select("id, product_id, cartons").eq("workspace_id", ws).eq("receipt_id", id),
    supabase.from("orders").select("order_number").eq("workspace_id", ws).eq("id", summary.order_id).maybeSingle(),
  ]);
  const lines = (linesRes.data ?? []) as Line[];
  const productsRes = await supabase.from("products").select("id, name, sku").eq("workspace_id", ws).in("id", lines.map((l) => l.product_id));
  const products = new Map<string, { name: string; sku: string }>(((productsRes.data ?? []) as { id: string; name: string; sku: string }[]).map((p): [string, { name: string; sku: string }] => [p.id, p]));
  const orderNumber = (orderRes.data as { order_number: string } | null)?.order_number ?? "";

  return (
    <>
      <div className="pagehead">
        <div>
          <h1 className="mono">{summary.receipt_number}</h1>
          <p className="muted">
            Received {fmtDate(summary.created_at)} · order <Link href={`/orders/${summary.order_id}`} className="mono">{orderNumber}</Link> · {summary.total_cartons} carton{summary.total_cartons === 1 ? "" : "s"}
            {summary.photos_missing > 0 && <> · <span className="tag warn">{summary.photos_missing} photo{summary.photos_missing === 1 ? "" : "s"} missing</span></>}
          </p>
        </div>
        <Link className="btn" href="/inventory/received">Back to received</Link>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Product</th><th className="num">Cartons</th></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td><b>{products.get(l.product_id)?.name ?? "Product"}</b><div className="mono muted small">{products.get(l.product_id)?.sku}</div></td>
                <td className="num"><b>{l.cartons}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Carton photos are added in a later slice.</p>
    </>
  );
}
