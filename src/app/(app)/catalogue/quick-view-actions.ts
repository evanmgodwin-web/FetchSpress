"use server";

import { loadMemberships } from "@/lib/productMemberships";
import { describe, type Named, type SubNamed } from "@/lib/memberships";
import { UUID_RE } from "@/lib/format";
import { marginBasis, marginPct, type LatestOrderLine, type PriceIn } from "@/lib/margin";
import { sizeLabel, type QuickViewData } from "@/lib/quickView";
import { productImageUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";
import { isCovered, loadOnOrder } from "@/lib/onOrder";
import { todayIn } from "@/lib/forecast";


type OrderRow = { id: string; order_number: string; order_date: string; status: string; supplier_id: string; created_at: string };

/** What the quick-view drawer shows for one product (decision 89). Read-only; the full page has everything else. */
export async function quickViewProduct(id: string): Promise<{ ok: true; data: QuickViewData } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That product could not be found." };
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const pRes = await supabase.from("products")
    .select("id, name, sku, gtin, msrp, length_value, width_value, height_value, dimension_unit, notes, primary_image_file_id")
    .eq("workspace_id", ws).eq("id", id).maybeSingle();
  const p = pRes.data as { id: string; name: string; sku: string; gtin: string | null; msrp: number | string | null;
    length_value: number | string | null; width_value: number | string | null; height_value: number | string | null; dimension_unit: string | null; notes: string | null; primary_image_file_id: string | null } | null;
  if (pRes.error || !p) return { ok: false, error: "That product could not be found." };

  const [catRes, subRes, priceRes, supRes, levelRes, lineRes] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", ws).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", ws).order("sort_order"),
    supabase.from("supplier_products").select("id, supplier_id, current_unit_cost, use_for_margin, margin_flagged_at").eq("workspace_id", ws).eq("product_id", id).is("archived_at", null).order("created_at"),
    supabase.from("suppliers").select("id, name").eq("workspace_id", ws),
    supabase.from("inventory_levels").select("cartons_on_hand, stock_status").eq("workspace_id", ws).eq("product_id", id).maybeSingle(),
    supabase.from("order_lines").select("order_id, quantity, unit_cost").eq("workspace_id", ws).eq("product_id", id).limit(2000),
  ]);
  const cats = describe((await loadMemberships(supabase, ws, [id])).get(id) ?? [], (catRes.data ?? []) as Named[], (subRes.data ?? []) as SubNamed[]);
  const names = new Map<string, string>(((supRes.data ?? []) as { id: string; name: string }[]).map((s): [string, string] => [s.id, s.name]));
  const prices = (priceRes.data ?? []) as { id: string; supplier_id: string; current_unit_cost: number | string; use_for_margin: boolean; margin_flagged_at: string | null }[];

  const lines = (lineRes.data ?? []) as { order_id: string; quantity: number; unit_cost: number | string }[];
  const orderIds = [...new Set(lines.map((l) => l.order_id))];
  let orders: OrderRow[] = [];
  for (let i = 0; i < orderIds.length; i += 200) {
    const oRes = await supabase.from("orders").select("id, order_number, order_date, status, supplier_id, created_at").eq("workspace_id", ws).in("id", orderIds.slice(i, i + 200));
    orders = orders.concat((oRes.data ?? []) as OrderRow[]);
  }
  const byId = new Map(orders.map((o): [string, OrderRow] => [o.id, o]));
  const history = lines
    .map((l) => ({ o: byId.get(l.order_id) as OrderRow, qty: l.quantity, unitCost: Number(l.unit_cost) }))
    .filter((h) => h.o)
    .sort((a, b) => b.o.order_date.localeCompare(a.o.order_date) || b.o.created_at.localeCompare(a.o.created_at) || b.o.id.localeCompare(a.o.id));
  const counted = history.filter((h) => h.o.status !== "canceled");
  const latestH = counted[0];
  const latest: LatestOrderLine | null = latestH ? { order_id: latestH.o.id, order_number: latestH.o.order_number, supplier_id: latestH.o.supplier_id, unit_cost: latestH.unitCost, created_at: latestH.o.created_at } : null;

  const priceIn: PriceIn[] = prices.map((x) => ({ id: x.id, supplier_id: x.supplier_id, cost: Number(x.current_unit_cost), use_for_margin: x.use_for_margin, flagged_at: x.margin_flagged_at }));
  const basis = marginBasis(priceIn, latest);
  const msrp = p.msrp === null || p.msrp === undefined || p.msrp === "" ? null : Number(p.msrp);
  const images = await productImageUrls(supabase, ws, [{ id: p.id, primary_image_file_id: p.primary_image_file_id }]);
  const level = levelRes.error ? null : (levelRes.data as { cartons_on_hand: number; stock_status: string } | null);
  // A low product that an In production or Shipped order covers reads "On order" (decision 218).
  const low = !!level && (level.stock_status === "reorder" || level.stock_status === "out");
  const onNow = low ? (await loadOnOrder(supabase, ws, [id], todayIn(workspace.timezone))).covered.get(id) : undefined;

  return {
    ok: true,
    data: {
      id: p.id, name: p.name, sku: p.sku, gtin: p.gtin,
      category: cats[0]?.category ?? null, subcategory: cats[0]?.subcategory ?? null, categories: cats.map((d) => d.label),
      msrp, currency: workspace.currency, imageUrl: images.get(p.id) ?? null,
      size: sizeLabel(p.length_value, p.width_value, p.height_value, p.dimension_unit),
      notes: p.notes && p.notes.trim() ? p.notes.trim().slice(0, 600) : null,
      stock: level ? { cartons: level.cartons_on_hand, status: level.stock_status, ...(isCovered(onNow) ? { onOrder: { orderId: onNow.order_id, number: onNow.number, shipped: onNow.status === "shipped", late: onNow.late } } : {}) } : null,
      prices: priceIn.map((x) => ({ supplier: names.get(x.supplier_id) ?? "Supplier", cost: x.cost, margin: basis.flagId === x.id })),
      margin: { pct: marginPct(msrp, basis.cost), cost: basis.cost, source: basis.source, orderNumber: basis.order?.order_number ?? null },
      orders: history.slice(0, 3).map((h) => ({ id: h.o.id, number: h.o.order_number, date: h.o.order_date, status: h.o.status, supplier: names.get(h.o.supplier_id) ?? "Supplier", qty: h.qty, unitCost: h.unitCost })),
      orderCount: history.length,
    },
  };
}
