import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/workspace";
import { UUID_RE } from "@/lib/format";
import { ActionForm } from "@/components/ActionForm";

export const dynamic = "force-dynamic";

type LineRow = { product_id: string; product_name_snapshot: string; sku_snapshot: string; quantity: number };

export default async function ReceivePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const { data: order } = await supabase.from("orders").select("id, order_number, status").eq("workspace_id", ws).eq("id", id).maybeSingle();
  if (!order) notFound();
  const o = order as { id: string; order_number: string; status: string };
  if (o.status !== "delivered") redirect(`/orders/${id}`);
  const { data: existing } = await supabase.from("inventory_receipts").select("id").eq("workspace_id", ws).eq("order_id", id).maybeSingle();
  if (existing) redirect(`/orders/${id}`);

  const { data } = await supabase.from("order_lines").select("product_id, product_name_snapshot, sku_snapshot, quantity").eq("workspace_id", ws).eq("order_id", id).order("product_name_snapshot");
  const lines = (data ?? []) as LineRow[];

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Receive inventory</h1>
          <p className="muted"><span className="mono">{o.order_number}</span>: enter how many cartons arrived for each product.</p>
        </div>
        <Link className="btn" href={`/orders/${id}`}>Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <ActionForm name="orders.receiveInventory" className="card stack narrow" guard>
        <input type="hidden" name="order_id" value={id} />
        {lines.map((l) => (
          <label key={l.product_id} className="qtyrow">
            <span>
              <b>{l.product_name_snapshot}</b>
              <span className="mono muted small"> {l.sku_snapshot} · {l.quantity.toLocaleString("en-US")} units ordered</span>
            </span>
            <input name={`qty_${l.product_id}`} inputMode="numeric" pattern="[0-9]*" placeholder="0" autoComplete="off" aria-label={`Cartons received for ${l.product_name_snapshot}`} />
          </label>
        ))}
        <p className="muted small">After you save, the receipt page lets you add carton photos from this computer or with a phone. A receipt can only be saved once per order.</p>
        <button type="submit" className="primary">Save receipt</button>
      </ActionForm>
    </>
  );
}
