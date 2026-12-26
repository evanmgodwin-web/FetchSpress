import { allProducts, allRows } from "@/lib/pagedProducts";
import { requireWorkspace } from "@/lib/workspace";
import { SalesMatcher, type Listing, type PickProduct } from "./SalesMatcher";

/** Finances, Sales (decision 284): say which product each listing sells. Only the channels switched on are shown (decision 327). */
export async function SalesTab({ etsy, shopify }: { etsy: boolean; shopify: boolean }) {
  const { supabase, workspace } = await requireWorkspace();
  const [listings, products, categories, subcategories] = await Promise.all([
    allRows<Listing>(supabase, "channel_listing_totals", workspace.id, "id, channel, listing_id, title, variation, sku, product_id, pieces_per_sale, ignored, matched_by, sold, revenue"),
    allProducts<{ id: string; name: string; sku: string; category_id: string | null; subcategory_id: string | null; archived_at: string | null }>(supabase, workspace.id, "id, name, sku, category_id, subcategory_id, archived_at"),
    allRows<{ id: string; name: string }>(supabase, "categories", workspace.id, "id, name"),
    allRows<{ id: string; name: string }>(supabase, "subcategories", workspace.id, "id, name"),
  ]);
  if (listings === null) return <div className="card"><p>Sales are not set up in this database yet.</p></div>;
  // Without the products there is nothing to recommend or choose, so say so rather than showing an empty list.
  if (products === null) return <div className="card"><p>Your products could not be loaded. Reload the page to try again.</p></div>;
  const named = new Map([...(categories ?? []), ...(subcategories ?? [])].map((x) => [x.id, x.name]));
  const pick: PickProduct[] = products.map((p) => ({
    id: p.id, name: p.name, sku: p.sku, archived: !!p.archived_at,
    extra: [p.category_id, p.subcategory_id].map((id) => (id ? named.get(id) ?? "" : "")).join(" "),
  }));
  const shown = listings.filter((l) => (l.channel === "shopify" ? shopify : etsy));
  return <SalesMatcher listings={shown} products={pick} currency={workspace.currency} etsy={etsy} />;
}
