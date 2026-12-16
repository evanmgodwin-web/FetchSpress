import Link from "next/link";
import { ShopifyImport } from "@/components/ShopifyImport";
import type { Existing, Lookups } from "@/lib/shopifyImport";
import { allProducts } from "@/lib/pagedProducts";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const { supabase, workspace } = await requireWorkspace();
  type Row = { id: string; shopify_variant_id: string | null; sku: string; name: string; gtin: string | null; msrp: number | string | null; category_id: string | null; subcategory_id: string | null; primary_image_file_id: string | null };
  const [catRes, subRes, products] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", workspace.id).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", workspace.id).order("sort_order"),
    allProducts<Row>(supabase, workspace.id, "id, shopify_variant_id, sku, name, gtin, msrp, category_id, subcategory_id, primary_image_file_id"),
  ]);
  const conn = await supabase.from("shopify_connections").select("shop_domain").eq("workspace_id", workspace.id).maybeSingle();
  const connectedShop = (conn.error ? null : (conn.data as { shop_domain: string } | null)?.shop_domain) ?? null;
  const ignRes = connectedShop ? await supabase.from("shopify_ignored").select("shopify_variant_id", { count: "exact", head: true }).eq("workspace_id", workspace.id) : null;
  const ignoredCount = ignRes && !ignRes.error ? ignRes.count ?? 0 : 0;
  const lookups: Lookups = {
    categories: (catRes.data ?? []) as Lookups["categories"],
    subcategories: (subRes.data ?? []) as Lookups["subcategories"],
  };
  const catName = new Map(lookups.categories.map((c) => [c.id, c.name]));
  const subName = new Map(lookups.subcategories.map((s) => [s.id, s.name]));
  const existing: Existing[] = (products ?? []).map((p) => ({
    id: p.id, shopifyVariantId: p.shopify_variant_id, sku: p.sku, name: p.name, gtin: p.gtin, msrp: p.msrp === null ? null : Number(p.msrp),
    categoryName: p.category_id ? catName.get(p.category_id) ?? "" : "", subcategoryName: p.subcategory_id ? subName.get(p.subcategory_id) ?? "" : "", hasImage: p.primary_image_file_id !== null,
  }));

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Import from Shopify</h1>
          <p className="muted">Bring your product list into the catalogue</p>
        </div>
        <Link className="btn" href="/catalogue">Cancel</Link>
      </div>
      <ShopifyImport existing={existing} lookups={lookups} currency={workspace.currency} workspaceId={workspace.id} connectedShop={connectedShop} ignoredCount={ignoredCount} />
    </>
  );
}
