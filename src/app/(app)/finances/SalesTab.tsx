import { allProducts, allRows } from "@/lib/pagedProducts";
import { requireWorkspace } from "@/lib/workspace";
import { SalesMatcher, type Listing, type PickProduct } from "./SalesMatcher";

/** Finances, Sales (decision 284): upload Etsy's sales file and say which product each listing sells. */
export async function SalesTab() {
  const { supabase, workspace } = await requireWorkspace();
  const [listings, products, brands, systems] = await Promise.all([
    allRows<Listing>(supabase, "channel_listing_totals", workspace.id, "id, title, variation, sku, product_id, pieces_per_sale, ignored, matched_by, sold, revenue"),
    allProducts<{ id: string; name: string; sku: string; brand_id: string | null; system_id: string | null; archived_at: string | null }>(supabase, workspace.id, "id, name, sku, brand_id, system_id, archived_at"),
    allRows<{ id: string; name: string }>(supabase, "brands", workspace.id, "id, name"),
    allRows<{ id: string; name: string }>(supabase, "systems", workspace.id, "id, name"),
  ]);
  if (listings === null) return <div className="card"><p>Sales are not set up in this database yet.</p></div>;
  const named = new Map([...(brands ?? []), ...(systems ?? [])].map((x) => [x.id, x.name]));
  const pick: PickProduct[] = (products ?? []).map((p) => ({
    id: p.id, name: p.name, sku: p.sku, archived: !!p.archived_at,
    extra: [p.brand_id, p.system_id].map((id) => (id ? named.get(id) ?? "" : "")).join(" "),
  }));
  return <SalesMatcher listings={listings} products={pick} currency={workspace.currency} />;
}
