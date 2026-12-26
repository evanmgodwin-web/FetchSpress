import { DailyShopifyCheck, NewShopifyProducts } from "@/components/ShopifySync";
import { featureOn } from "@/lib/features";
import { allProducts, allRows } from "@/lib/pagedProducts";
import type { NewProduct } from "@/lib/shopifySales";
import { requireWorkspace } from "@/lib/workspace";

/**
 * Home's part of the Shopify connection (decision 326): shows what the last check found and, once a day, starts the next one.
 * Only an Owner's visit can check, because only an Owner can use the saved connection.
 */
export async function ShopifyHome() {
  const { supabase, user, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const conn = await supabase.from("shopify_connections").select("shop_domain, scopes").eq("workspace_id", ws).maybeSingle();
  const c = conn.data as { shop_domain: string; scopes: string } | null;
  if (!c) return null;
  const [state, role, salesOn] = await Promise.all([
    supabase.from("shopify_sync").select("shop_domain, new_products, products_checked_at, sales_synced_at").eq("workspace_id", ws).maybeSingle(),
    supabase.from("workspace_members").select("role").eq("workspace_id", ws).eq("user_id", user.id).maybeSingle(),
    featureOn("shopify_sales"),
  ]);
  if (state.error) return null; // the database change has not been run yet
  const found = state.data as { shop_domain: string; new_products: NewProduct[]; products_checked_at: string | null; sales_synced_at: string | null } | null;
  const s = found && found.shop_domain === c.shop_domain ? found : null;

  const day = (at: string | number) => new Date(at).toLocaleDateString("en-CA", { timeZone: workspace.timezone });
  const stale = (at: string | null | undefined) => !at || day(at) !== day(Date.now());
  const owner = (role.data as { role?: string } | null)?.role === "owner";
  // Sales are read on their own only after the first import was started by hand.
  const salesDue = owner && salesOn && c.scopes.split(",").includes("read_orders") && !!s?.sales_synced_at && stale(s.sales_synced_at);

  let shown: NewProduct[] = s?.new_products ?? [];
  if (shown.length) { // something added or ignored since the check drops off without asking Shopify again
    const [products, ignored] = await Promise.all([
      allProducts<{ sku: string; shopify_variant_id: string | null }>(supabase, ws, "sku, shopify_variant_id"),
      allRows<{ shopify_variant_id: string }>(supabase, "shopify_ignored", ws, "shopify_variant_id"),
    ]);
    const gone = new Set([...(products ?? []).flatMap((p) => (p.shopify_variant_id ? [p.shopify_variant_id] : [])), ...(ignored ?? []).map((i) => i.shopify_variant_id)]);
    const skus = new Set((products ?? []).map((p) => p.sku.toLowerCase()));
    shown = shown.map((p) => ({ ...p, variants: p.variants.filter((v) => !gone.has(v.id) && !(v.sku && skus.has(v.sku.toLowerCase()))) })).filter((p) => p.variants.length);
  }
  const checked = s?.products_checked_at
    ? `Checked ${new Date(s.products_checked_at).toLocaleString("en-US", { timeZone: workspace.timezone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
    : "";
  return (
    <>
      <DailyShopifyCheck products={owner && stale(s?.products_checked_at)} sales={salesDue} />
      <NewShopifyProducts products={shown} checked={checked} />
    </>
  );
}
