import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { STATUS_LABEL } from "@/lib/format";
import { todayIn } from "@/lib/forecast";
import { NewOrderForm } from "@/components/NewOrderForm";
import { UUID_RE } from "@/lib/format";
import { timedPage } from "@/lib/timingPage";

export const dynamic = "force-dynamic";

async function NewOrderPage({ searchParams }: { searchParams: Promise<{ product?: string; supplier?: string }> }) {
  const sp = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  // Only the suppliers are loaded up front; products are searched in the database as the person types (decision 111).
  const { data: supplierData } = await supabase.from("suppliers").select("id, name, default_production_days").eq("workspace_id", ws).is("archived_at", null).order("name");
  const suppliers = (supplierData ?? []) as { id: string; name: string; default_production_days: number | null }[];

  // Started from a product (decision 137): the product is already on the order, with the supplier whose price is used for margin
  // (or, failing that, the first supplier added) and that supplier's cost. A product nobody supplies yet starts with no supplier chosen.
  let start: { product: { id: string; name: string; sku: string }; supplierId: string; cost: number | null } | null = null;
  const productId = sp.product ?? "";
  if (UUID_RE.test(productId)) {
    const [prodRes, priceRes] = await Promise.all([
      supabase.from("products").select("id, name, sku").eq("workspace_id", ws).eq("id", productId).maybeSingle(),
      supabase.from("supplier_products").select("id, supplier_id, current_unit_cost, use_for_margin, created_at").eq("workspace_id", ws).eq("product_id", productId).is("archived_at", null),
    ]);
    const prod = prodRes.data as { id: string; name: string; sku: string } | null;
    if (prod) {
      const active = new Set(suppliers.map((s) => s.id));
      const prices = ((priceRes.data ?? []) as { id: string; supplier_id: string; current_unit_cost: number | string; use_for_margin: boolean; created_at: string }[])
        .filter((p) => active.has(p.supplier_id))
        .sort((a, b) => Number(b.use_for_margin) - Number(a.use_for_margin) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      start = { product: prod, supplierId: prices[0]?.supplier_id ?? "", cost: prices[0] ? Number(prices[0].current_unit_cost) : null };
    }
  }

  // Started from a supplier's page: that supplier is already chosen.
  const from = suppliers.find((s) => s.id === sp.supplier)?.id ?? "";

  return (
    <>
      <div className="pagehead">
        <div><h1>New order</h1><div className="muted">Supplier costs fill in from the catalogue. Edited costs stay on this order unless you opt in.</div></div>
        <Link className="btn" href="/orders">Cancel</Link>
      </div>
      {start && <div className="notice" role="status">Started from <b>{start.product.name}</b>. {start.supplierId ? "Enter the quantity to continue." : "No supplier prices this product yet: choose a supplier, then enter the quantity and cost."}</div>}
      {suppliers.length === 0 ? (
        <div className="empty">Add a supplier first, then you can create orders from them.</div>
      ) : (
        <NewOrderForm
          workspaceId={ws} currency={workspace.currency} today={todayIn(workspace.timezone)} suppliers={suppliers} start={start} supplier={from}
          statuses={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))}
        />
      )}
    </>
  );
}

export default timedPage("new order", NewOrderPage);
