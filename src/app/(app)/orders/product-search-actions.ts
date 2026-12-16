"use server";

import { UUID_RE } from "@/lib/format";
import { chunk } from "@/lib/paging";
import { rankHits, type OrderHit } from "@/lib/orderDraft";
import { requireWorkspace } from "@/lib/workspace";

type Row = { id: string; name: string; sku: string; gtin: string | null };

/**
 * Product search for the new-order screen (decision 111): asked of the database as the person types instead of loading the whole
 * catalogue into the page. Uses the same fuzzy search as the product lists, then marks which results the chosen supplier has an
 * active price for. Products linked to the supplier are listed first.
 */
export async function searchOrderProducts(supplierId: string, query: string): Promise<{ ok: true; hits: OrderHit[] } | { ok: false; error: string }> {
  const q = String(query ?? "").trim().slice(0, 100);
  if (!q) return { ok: true, hits: [] };
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("search_products", { p_workspace: workspace.id, p_query: q, p_limit: 60, p_offset: 0, p_archived: "active" });
  if (error) return { ok: false, error: "The product search is not available right now. Try again in a moment." };
  const rows = (data ?? []) as Row[];
  const costs = await pricesFor(supplierId, rows.map((r) => r.id));
  const hits = rows.map((r) => ({ id: r.id, name: r.name, sku: r.sku, gtin: r.gtin, linked: costs.has(r.id), cost: costs.get(r.id) ?? null }));
  return { ok: true, hits: rankHits(hits) };
}

/** The supplier's current price for each of the given products (only those it has an active price for), keyed by product id. */
export async function supplierPrices(supplierId: string, productIds: string[]): Promise<Record<string, number>> {
  const ids = (Array.isArray(productIds) ? productIds : []).map(String).filter((id) => UUID_RE.test(id)).slice(0, 200);
  return Object.fromEntries(await pricesFor(supplierId, ids));
}

async function pricesFor(supplierId: string, productIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!UUID_RE.test(String(supplierId)) || productIds.length === 0) return out;
  const { supabase, workspace } = await requireWorkspace();
  const results = await Promise.all(chunk(productIds, 50).map((c) =>
    supabase.from("supplier_products").select("product_id, current_unit_cost").eq("workspace_id", workspace.id).eq("supplier_id", supplierId).is("archived_at", null).in("product_id", c)));
  for (const r of results) for (const p of (r.data ?? []) as { product_id: string; current_unit_cost: number | string }[]) out.set(p.product_id, Number(p.current_unit_cost));
  return out;
}
