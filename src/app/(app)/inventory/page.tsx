import { InventoryTabs } from "@/components/InventoryTabs";
import { requireWorkspace } from "@/lib/workspace";
import { breakCarton, undoBreak } from "./actions";

export const dynamic = "force-dynamic";

type Level = { product_id: string; cartons_on_hand: number; needs_reorder: boolean; stock_status: "none" | "out" | "reorder" | "ok" };
type ProductRow = { id: string; name: string; sku: string };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ q?: string; note?: string; undo?: string; error?: string }> }) {
  const { q = "", note, undo, error } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const [productsRes, levelsRes] = await Promise.all([
    supabase.from("products").select("id, name, sku").eq("workspace_id", ws).order("name").limit(1000),
    supabase.from("inventory_levels").select("product_id, cartons_on_hand, needs_reorder, stock_status").eq("workspace_id", ws),
  ]);
  if (productsRes.error) throw new Error(productsRes.error.message);
  if (levelsRes.error) throw new Error(`Inventory is not set up in the database yet (${levelsRes.error.message}). Apply the inventory migration.`);

  const levels = new Map<string, Level>(((levelsRes.data ?? []) as Level[]).map((l): [string, Level] => [l.product_id, l]));
  const term = q.trim().toLowerCase();
  const all = (productsRes.data ?? []) as ProductRow[];
  const products = term ? all.filter((p) => p.name.toLowerCase().includes(term) || p.sku.toLowerCase().includes(term)) : all;
  const totalCartons = [...levels.values()].reduce((n, l) => n + l.cartons_on_hand, 0);
  const reorder = [...levels.values()].filter((l) => l.needs_reorder).length;

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Inventory</h1>
          <p className="muted">Cartons on hand for every product</p>
        </div>
        <form method="get" className="search" role="search">
          <label className="sr">Search products</label>
          <input name="q" defaultValue={q} placeholder="Search name or SKU" type="search" />
          <button type="submit">Search</button>
        </form>
      </div>
      <InventoryTabs active="onhand" />
      {error && <p className="alert" role="alert">{error}</p>}
      {note && (
        <div className="notice row spread" role="status">
          <span>{note}</span>
          {undo && (
            <form action={undoBreak}>
              <input type="hidden" name="event_id" value={undo} />
              <button type="submit">Undo</button>
            </form>
          )}
        </div>
      )}
      <div className="tiles">
        <div className="tile"><span>Products</span><b>{all.length}</b></div>
        <div className="tile"><span>Cartons on hand</span><b>{totalCartons}</b></div>
        <div className={`tile${reorder ? " warn" : ""}`}><span>Reorder soon</span><b>{reorder}</b></div>
      </div>
      {products.length === 0 ? (
        <div className="empty">{all.length === 0 ? "No products yet." : `No products match “${q}”.`}</div>
      ) : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Product</th><th className="num">Cartons on hand</th><th>Status</th><th className="num">Action</th></tr></thead>
            <tbody>
              {products.map((p) => {
                const lv = levels.get(p.id);
                const n = lv?.cartons_on_hand ?? 0;
                const flag = lv?.stock_status === "reorder" || lv?.stock_status === "out";
                return (
                  <tr key={p.id} className={flag ? "flag" : undefined}>
                    <td><b>{p.name}</b><div className="mono muted small">{p.sku}</div></td>
                    <td className="num"><b className="bigno">{n}</b></td>
                    <td>
                      {!lv || lv.stock_status === "none" ? <span className="tag">No stock recorded</span>
                        : lv.stock_status === "out" ? <span className="tag late">Out of stock · reorder</span>
                        : lv.stock_status === "reorder" ? <span className="tag late">Reorder · 1 carton left</span>
                        : <span className="tag ok">In stock</span>}
                    </td>
                    <td className="num">
                      <form action={breakCarton}>
                        <input type="hidden" name="product_id" value={p.id} />
                        <button type="submit" disabled={n <= 0} aria-label={`Break one carton of ${p.name}`}>Break carton</button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
