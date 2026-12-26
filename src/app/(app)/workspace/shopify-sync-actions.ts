"use server";

import { revalidatePath } from "next/cache";
import { featureOn } from "@/lib/features";
import { allProducts, allRows } from "@/lib/pagedProducts";
import { SHOPIFY_API_VERSION } from "@/lib/shopifyAuth";
import { fetchShopifyFeed } from "@/lib/shopifyProducts";
import { ORDERS_PAGE, ORDERS_QUERY, newProducts, saleRows, type GqlOrder, type ShopifySaleRow } from "@/lib/shopifySales";
import { accessTokenFor } from "@/lib/shopifyToken";
import { requireWorkspace } from "@/lib/workspace";

const PAGES_PER_CALL = 4, FIRST_IMPORT_DAYS = 365, MAX_KEPT = 200;

async function store() {
  const { supabase, workspace } = await requireWorkspace();
  const conn = await supabase.from("shopify_connections").select("shop_domain, scopes").eq("workspace_id", workspace.id).maybeSingle();
  const c = conn.data as { shop_domain: string; scopes: string } | null;
  return { supabase, ws: workspace.id, shop: c?.shop_domain ?? null, scopes: (c?.scopes ?? "").split(",") };
}

/** Looks for products in the store that the catalogue does not have yet. Nothing is added to the catalogue. */
export async function checkNewProducts(): Promise<{ ok: boolean; message?: string }> {
  const { supabase, ws, shop } = await store();
  if (!shop) return { ok: false, message: "Shopify is not connected." };
  try {
    const token = await accessTokenFor(supabase, ws, shop);
    const [feed, products, ignored] = await Promise.all([
      fetchShopifyFeed(shop, token),
      allProducts<{ sku: string; shopify_variant_id: string | null }>(supabase, ws, "sku, shopify_variant_id"),
      allRows<{ shopify_variant_id: string }>(supabase, "shopify_ignored", ws, "shopify_variant_id"),
    ]);
    if (!products || !ignored) return { ok: false, message: "The catalogue could not be read." };
    const found = newProducts(feed.products, new Set(products.flatMap((p) => (p.shopify_variant_id ? [p.shopify_variant_id] : []))),
      new Set(products.map((p) => p.sku.toLowerCase())), new Set(ignored.map((i) => i.shopify_variant_id)));
    const before = await supabase.from("shopify_sync").select("shop_domain").eq("workspace_id", ws).maybeSingle();
    const otherStore = !!before.data && (before.data as { shop_domain: string }).shop_domain !== shop;
    const saved = await supabase.from("shopify_sync").upsert({ workspace_id: ws, shop_domain: shop, ...(otherStore ? { sales_synced_at: null } : {}), new_products: found.slice(0, MAX_KEPT), products_checked_at: new Date().toISOString() }, { onConflict: "workspace_id" });
    if (saved.error) return { ok: false, message: "What was found could not be saved." };
    revalidatePath("/home");
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Shopify could not be checked." };
  }
}

async function ordersPage(shop: string, token: string, variables: Record<string, unknown>, tries = 0): Promise<{ zone: string; nodes: GqlOrder[]; next: string | null }> {
  const res = await fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query: ORDERS_QUERY, variables }), cache: "no-store",
  });
  const json = res.ok ? ((await res.json()) as { data?: { shop?: { ianaTimezone?: string }; orders?: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlOrder[] } }; errors?: { message?: string; extensions?: { code?: string } }[] }) : null;
  if (tries < 3 && (res.status === 429 || json?.errors?.some((e) => e.extensions?.code === "THROTTLED"))) {
    await new Promise((r) => setTimeout(r, 2000));
    return ordersPage(shop, token, variables, tries + 1);
  }
  if (!json) throw new Error(`Shopify answered with an error (${res.status}).`);
  if (json.errors?.length || !json.data?.orders) throw new Error(`Shopify could not list the orders: ${json.errors?.[0]?.message ?? "no data came back"}`);
  const { pageInfo, nodes } = json.data.orders;
  return { zone: json.data.shop?.ianaTimezone ?? "UTC", nodes, next: pageInfo.hasNextPage ? pageInfo.endCursor : null };
}

export type SalesStep = { ok: true; added: number; updated: number; next: { cursor: string; startedAt: string } | null } | { ok: false; error: string };

/**
 * One stretch of the sales import. The browser calls again with `next` until it is null, so a long history never runs into the
 * server's time limit. The first run reads 12 months; later runs read the orders changed since the last finished run.
 */
export async function syncSales(from: { cursor: string; startedAt: string } | null): Promise<SalesStep> {
  if (!(await featureOn("shopify_sales"))) return { ok: false, error: "Shopify sales is not switched on for this workspace." };
  const { supabase, ws, shop, scopes } = await store();
  if (!shop) return { ok: false, error: "Shopify is not connected." };
  if (!scopes.includes("read_orders")) return { ok: false, error: "FetchSpress has not been allowed to read orders yet." };
  const startedAt = from && !Number.isNaN(Date.parse(from.startedAt)) ? from.startedAt : new Date().toISOString();
  const state = await supabase.from("shopify_sync").select("shop_domain, sales_synced_at").eq("workspace_id", ws).maybeSingle();
  if (state.error) return { ok: false, error: "Shopify sales are not set up in this database yet." };
  const s = state.data as { shop_domain: string; sales_synced_at: string | null } | null;
  const since = s && s.shop_domain === shop ? s.sales_synced_at : null;
  // An hour of overlap, so an order changed while the last run was reading is not missed (reading one twice changes nothing).
  const query = since ? `updated_at:>='${new Date(Date.parse(since) - 3_600_000).toISOString()}'`
    : `created_at:>='${new Date(Date.parse(startedAt) - FIRST_IMPORT_DAYS * 86_400_000).toISOString()}'`;
  try {
    const token = await accessTokenFor(supabase, ws, shop);
    const rows: ShopifySaleRow[] = [];
    let cursor: string | null = from?.cursor ?? null;
    for (let page = 0; page < PAGES_PER_CALL; page++) {
      const got: { zone: string; nodes: GqlOrder[]; next: string | null } = await ordersPage(shop, token, { first: ORDERS_PAGE, after: cursor, query });
      rows.push(...saleRows(got.nodes, got.zone));
      cursor = got.next;
      if (!cursor) break;
    }
    let added = 0, updated = 0;
    for (let i = 0; i < rows.length; i += 1000) {
      const done = await supabase.rpc("import_channel_sales", { p_workspace_id: ws, p_channel: "shopify", p_rows: rows.slice(i, i + 1000) });
      if (done.error) return { ok: false, error: "The sales could not be saved." };
      const d = done.data as { added: number; updated: number };
      added += d.added; updated += d.updated;
    }
    if (!cursor) {
      await linkByShopifyProduct(supabase, ws);
      const saved = await supabase.from("shopify_sync").upsert({ workspace_id: ws, shop_domain: shop, sales_synced_at: startedAt, ...(s && s.shop_domain !== shop ? { new_products: [], products_checked_at: null } : {}) }, { onConflict: "workspace_id" });
      if (saved.error) return { ok: false, error: "The sales were saved, but not how far they were read." };
      revalidatePath("/finances");
    }
    return { ok: true, added, updated, next: cursor ? { cursor, startedAt } : null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The sales could not be read from Shopify." };
  }
}

/** A sold variant the catalogue is already linked to (by the product sync) is matched even when its SKU differs or is blank. */
async function linkByShopifyProduct(supabase: Awaited<ReturnType<typeof requireWorkspace>>["supabase"], ws: string) {
  const [listings, products] = await Promise.all([
    allRows<{ id: string; channel: string; listing_id: string; product_id: string | null; matched_by: string | null; ignored: boolean }>(supabase, "channel_listings", ws, "id, channel, listing_id, product_id, matched_by, ignored"),
    allProducts<{ id: string; shopify_variant_id: string | null }>(supabase, ws, "id, shopify_variant_id"),
  ]);
  if (!listings || !products) return;
  const byVariant = new Map(products.flatMap((p) => (p.shopify_variant_id ? [[p.shopify_variant_id, p.id] as const] : [])));
  for (const l of listings) {
    const productId = byVariant.get(l.listing_id);
    if (l.channel !== "shopify" || !productId || l.product_id || l.matched_by || l.ignored) continue;
    await supabase.from("channel_listings").update({ product_id: productId, matched_by: "sku" }).eq("workspace_id", ws).eq("id", l.id);
  }
}
