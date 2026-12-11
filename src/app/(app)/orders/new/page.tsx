import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { UUID_RE, money } from "@/lib/format";
import { createOrder } from "../actions";

export const dynamic = "force-dynamic";

type PriceRow = { product_id: string; current_unit_cost: number | string };
type ProductRow = { id: string; name: string; sku: string };

export default async function NewOrderPage({ searchParams }: { searchParams: Promise<{ supplier?: string; error?: string }> }) {
  const { supplier, error } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const { data: supplierData } = await supabase.from("suppliers").select("id, name").eq("workspace_id", ws).is("archived_at", null).order("name");
  const suppliers = (supplierData ?? []) as { id: string; name: string }[];
  const chosen = supplier && UUID_RE.test(supplier) ? suppliers.find((s) => s.id === supplier) : undefined;

  let rows: { product: ProductRow; cost: number }[] = [];
  if (chosen) {
    const { data: priceData } = await supabase.from("supplier_products").select("product_id, current_unit_cost").eq("workspace_id", ws).eq("supplier_id", chosen.id).is("archived_at", null);
    const prices = (priceData ?? []) as PriceRow[];
    const { data: productData } = await supabase.from("products").select("id, name, sku").eq("workspace_id", ws).in("id", prices.map((p) => p.product_id)).order("name");
    const cost = new Map<string, number>(prices.map((p): [string, number] => [p.product_id, Number(p.current_unit_cost)]));
    rows = ((productData ?? []) as ProductRow[]).map((product) => ({ product, cost: cost.get(product.id) ?? 0 }));
  }
  const today = new Date().toLocaleDateString("en-CA", { timeZone: workspace.timezone });

  return (
    <>
      <div className="pagehead">
        <h1>New order</h1>
        <Link className="btn" href="/orders">Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}

      <form method="get" className="card row narrow" style={{ marginBottom: 16 }}>
        <label style={{ flex: 1 }}>
          Supplier
          <select name="supplier" defaultValue={chosen?.id ?? ""} aria-label="Supplier">
            <option value="" disabled>Choose a supplier</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <button type="submit">{chosen ? "Change supplier" : "Continue"}</button>
      </form>
      {suppliers.length === 0 && <div className="empty">Add a supplier first, then price your products from them.</div>}

      {chosen && (
        rows.length === 0 ? (
          <div className="empty">{chosen.name} has no priced products yet. Open a product in the Catalogue and add this supplier&apos;s price, then come back.</div>
        ) : (
          <form action={createOrder} className="card stack">
            <input type="hidden" name="supplier_id" value={chosen.id} />
            <input type="hidden" name="idempotency_key" value={randomUUID()} />
            <h2>{chosen.name}</h2>
            <div className="two">
              <label>Order date<input name="order_date" type="date" defaultValue={today} required /></label>
              <label>Production days (business days)<input name="production_days" inputMode="numeric" defaultValue="30" required /></label>
            </div>
            <label>Supplier invoice number (optional)<input name="invoice" /></label>
            <h3>Products</h3>
            <p className="muted small">Enter a quantity for each product on this order. Leave the rest blank.</p>
            <div className="tablewrap flat">
              <table>
                <thead><tr><th>Product</th><th className="num">Quantity</th><th className="num">Unit cost ({workspace.currency})</th></tr></thead>
                <tbody>
                  {rows.map(({ product, cost }) => (
                    <tr key={product.id}>
                      <td><b>{product.name}</b><div className="mono muted small">{product.sku}</div></td>
                      <td className="num"><input name={`qty_${product.id}`} inputMode="numeric" placeholder="0" aria-label={`Quantity of ${product.name}`} className="narrowin" /></td>
                      <td className="num"><input name={`cost_${product.id}`} inputMode="decimal" defaultValue={cost.toFixed(4)} aria-label={`Unit cost of ${product.name}`} className="narrowin" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>Freight (optional)</h3>
            <div className="two">
              <label>Amount ({workspace.currency})<input name="freight_amount" inputMode="decimal" placeholder="0.00" /></label>
              <label>Method
                <select name="freight_method" defaultValue="">
                  <option value="">Not set</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option>
                </select>
              </label>
            </div>
            <p className="muted small">Unit costs start from {chosen.name}&apos;s current prices ({money(rows[0].cost, workspace.currency)} for the first product) and can be changed for this order.</p>
            <div className="row"><button type="submit" className="primary">Create order</button></div>
          </form>
        )
      )}
    </>
  );
}
