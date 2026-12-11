import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductForm, type ProductValues } from "@/components/ProductForm";
import { UUID_RE, money } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";
import { addSupplierPrice, archiveSupplierPrice, saveProduct } from "../actions";

export const dynamic = "force-dynamic";

type PriceRow = { id: string; supplier_id: string; current_unit_cost: number | string; use_for_margin: boolean; archived_at: string | null };

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;

  const productRes = await supabase.from("products").select("id, name, sku, brand_id, system_id, gtin, msrp, length_value, width_value, height_value, dimension_unit, notes").eq("workspace_id", ws).eq("id", id).maybeSingle();
  const product = productRes.data as (ProductValues & { id: string; name: string }) | null;
  if (!product) notFound();

  const [brandsRes, systemsRes, pricesRes, suppliersRes, levelRes] = await Promise.all([
    supabase.from("brands").select("id, name").eq("workspace_id", ws).order("name"),
    supabase.from("systems").select("id, name, brand_id").eq("workspace_id", ws).order("name"),
    supabase.from("supplier_products").select("id, supplier_id, current_unit_cost, use_for_margin, archived_at").eq("workspace_id", ws).eq("product_id", id).order("created_at"),
    supabase.from("suppliers").select("id, name, archived_at").eq("workspace_id", ws).order("name"),
    supabase.from("inventory_levels").select("cartons_on_hand, stock_status").eq("workspace_id", ws).eq("product_id", id).maybeSingle(),
  ]);
  const prices = ((pricesRes.data ?? []) as PriceRow[]).filter((p) => !p.archived_at);
  const suppliers = (suppliersRes.data ?? []) as { id: string; name: string; archived_at: string | null }[];
  const supplierName = new Map<string, string>(suppliers.map((s): [string, string] => [s.id, s.name]));
  const priced = new Set(prices.map((p) => p.supplier_id));
  const available = suppliers.filter((s) => !s.archived_at && !priced.has(s.id));
  const level = levelRes.error ? null : (levelRes.data as { cartons_on_hand: number; stock_status: string } | null);
  const msrp = product.msrp === null || product.msrp === undefined ? null : Number(product.msrp);

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{product.name}</h1>
          <p className="muted"><span className="mono">{product.sku}</span>{level && <> · {level.cartons_on_hand} carton{level.cartons_on_hand === 1 ? "" : "s"} on hand</>}</p>
        </div>
        <Link className="btn" href="/catalogue">Back to catalogue</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="grid2">
        <section className="card">
          <h2>Details</h2>
          <ProductForm action={saveProduct} product={product} brands={(brandsRes.data ?? []) as { id: string; name: string }[]} systems={(systemsRes.data ?? []) as { id: string; name: string; brand_id: string }[]} submitLabel="Save changes" />
        </section>
        <section className="card stack">
          <h2>Supplier prices</h2>
          {prices.length === 0 ? <p className="muted">No supplier prices yet.</p> : (
            <ul className="plain">
              {prices.map((p) => {
                const cost = Number(p.current_unit_cost);
                const margin = msrp && msrp > 0 ? ((msrp - cost) / msrp) * 100 : null;
                return (
                  <li key={p.id}>
                    <span>
                      <b>{supplierName.get(p.supplier_id) ?? "Supplier"}</b>
                      {p.use_for_margin && <span className="tag ok" style={{ marginLeft: 8 }}>Used for margin</span>}
                      <div className="muted small">{money(cost, cur)} each{margin !== null && <> · {margin.toFixed(1)}% margin at MSRP</>}</div>
                    </span>
                    <form action={archiveSupplierPrice}>
                      <input type="hidden" name="product_id" value={id} />
                      <input type="hidden" name="price_id" value={p.id} />
                      <button type="submit" aria-label={`Archive price from ${supplierName.get(p.supplier_id) ?? "supplier"}`}>Archive</button>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
          {available.length > 0 ? (
            <form action={addSupplierPrice} className="stack">
              <input type="hidden" name="product_id" value={id} />
              <h3>Add a supplier price</h3>
              <select name="supplier_id" aria-label="Supplier" defaultValue="">
                <option value="" disabled>Choose supplier</option>
                {available.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input name="unit_cost" inputMode="decimal" placeholder="Unit cost, e.g. 8.4000" aria-label="Unit cost" />
              <button type="submit">Add price</button>
            </form>
          ) : (
            <p className="muted small">{suppliers.length === 0 ? "Add a supplier first, then you can price this product." : "Every active supplier already has a price for this product."}</p>
          )}
          <p className="muted small">The first active price is the one used for margin. Choosing a different one comes in a later slice.</p>
        </section>
      </div>
    </>
  );
}
