import type { SupabaseClient } from "@supabase/supabase-js";
import { marginBasis, marginPct, type LatestOrderLine, type PriceIn } from "@/lib/margin";

/**
 * Margin % for a page of products at once (the product page works it out one product at a time). Same rule as everywhere
 * (decision 17, `marginBasis`): the cost of the product's latest order that is not canceled, else the supplier price the person
 * chose. A product with no MSRP or no cost has no margin (null). Looks up only the given products.
 */
export async function loadMarginPcts(supabase: SupabaseClient, workspaceId: string, products: { id: string; msrp: number | string | null }[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const ids = products.map((p) => p.id);
  const prices = new Map<string, PriceIn[]>();
  const lines: { product_id: string; order_id: string; unit_cost: number | string }[] = [];
  for (let i = 0; i < ids.length; i += 25) {
    const part = ids.slice(i, i + 25);
    const [priceRes, lineRes] = await Promise.all([
      supabase.from("supplier_products").select("id, product_id, supplier_id, current_unit_cost, use_for_margin, margin_flagged_at").eq("workspace_id", workspaceId).is("archived_at", null).in("product_id", part).order("created_at"),
      supabase.from("order_lines").select("product_id, order_id, unit_cost").eq("workspace_id", workspaceId).in("product_id", part).limit(1000),
    ]);
    for (const r of (priceRes.error ? [] : (priceRes.data ?? [])) as { id: string; product_id: string; supplier_id: string; current_unit_cost: number | string; use_for_margin: boolean; margin_flagged_at: string | null }[]) {
      const list = prices.get(r.product_id) ?? [];
      list.push({ id: r.id, supplier_id: r.supplier_id, cost: Number(r.current_unit_cost), use_for_margin: r.use_for_margin, flagged_at: r.margin_flagged_at });
      prices.set(r.product_id, list);
    }
    if (!lineRes.error) lines.push(...((lineRes.data ?? []) as typeof lines));
  }
  const orderIds = [...new Set(lines.map((l) => l.order_id))];
  const orders = new Map<string, { id: string; order_number: string; order_date: string; status: string; supplier_id: string; created_at: string }>();
  for (let i = 0; i < orderIds.length; i += 200) {
    const res = await supabase.from("orders").select("id, order_number, order_date, status, supplier_id, created_at").eq("workspace_id", workspaceId).in("id", orderIds.slice(i, i + 200));
    for (const o of (res.error ? [] : (res.data ?? [])) as { id: string; order_number: string; order_date: string; status: string; supplier_id: string; created_at: string }[]) orders.set(o.id, o);
  }
  const latest = new Map<string, { o: { id: string; order_number: string; order_date: string; supplier_id: string; created_at: string }; cost: number }>();
  for (const l of lines) {
    const o = orders.get(l.order_id);
    if (!o || o.status === "canceled") continue;
    const cur = latest.get(l.product_id);
    const better = !cur || o.order_date > cur.o.order_date || (o.order_date === cur.o.order_date && (o.created_at > cur.o.created_at || (o.created_at === cur.o.created_at && o.id > cur.o.id)));
    if (better) latest.set(l.product_id, { o, cost: Number(l.unit_cost) });
  }
  for (const p of products) {
    const lt = latest.get(p.id);
    const line: LatestOrderLine | null = lt ? { order_id: lt.o.id, order_number: lt.o.order_number, supplier_id: lt.o.supplier_id, unit_cost: lt.cost, created_at: lt.o.created_at } : null;
    const basis = marginBasis(prices.get(p.id) ?? [], line);
    const msrp = p.msrp === null || p.msrp === undefined || p.msrp === "" ? null : Number(p.msrp);
    out.set(p.id, marginPct(msrp, basis.cost));
  }
  return out;
}
