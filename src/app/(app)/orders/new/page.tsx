import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { STATUS_LABEL } from "@/lib/format";
import { todayIn } from "@/lib/forecast";
import { allRows } from "@/lib/pagedProducts";
import { NewOrderForm } from "@/components/NewOrderForm";

export const dynamic = "force-dynamic";

export default async function NewOrderPage() {
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const [{ data: supplierData }, productRows, priceRows] = await Promise.all([
    supabase.from("suppliers").select("id, name").eq("workspace_id", ws).is("archived_at", null).order("name"),
    allRows<{ id: string; name: string; sku: string; gtin: string | null }>(supabase, "products", ws, "id, name, sku, gtin"),
    allRows<{ supplier_id: string; product_id: string; current_unit_cost: number | string; archived_at: string | null }>(supabase, "supplier_products", ws, "id, supplier_id, product_id, current_unit_cost, archived_at"),
  ]);
  const suppliers = (supplierData ?? []) as { id: string; name: string }[];

  return (
    <>
      <div className="pagehead">
        <div><h1>New order</h1><div className="muted">Supplier costs fill in from the catalogue. Edited costs stay on this order unless you opt in.</div></div>
        <Link className="btn" href="/orders">Cancel</Link>
      </div>
      {productRows === null || priceRows === null ? (
        <p className="alert" role="alert">The catalogue could not be loaded. Refresh the page to try again.</p>
      ) : suppliers.length === 0 ? (
        <div className="empty">Add a supplier first, then you can create orders from them.</div>
      ) : (
        <NewOrderForm
          workspaceId={ws} currency={workspace.currency} today={todayIn(workspace.timezone)} suppliers={suppliers}
          products={productRows}
          links={priceRows.filter((r) => !r.archived_at).map((r) => ({ supplier_id: r.supplier_id, product_id: r.product_id, cost: Number(r.current_unit_cost) }))}
          statuses={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))}
        />
      )}
    </>
  );
}
