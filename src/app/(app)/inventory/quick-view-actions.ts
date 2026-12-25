"use server";

import { describe, type Named, type SubNamed } from "@/lib/memberships";
import { loadMemberships } from "@/lib/productMemberships";
import { UUID_RE } from "@/lib/format";
import { todayIn } from "@/lib/forecast";
import { cartonHistory, type CartonEvent, type InventoryQuickViewData } from "@/lib/inventoryQuickView";
import { isCovered, loadOnOrder } from "@/lib/onOrder";
import { productImageUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";

const SHOWN = 8;
type EventRow = { id: string; event_type: CartonEvent["kind"]; cartons: number; created_at: string; receipt_line_id: string | null };
type OrderRow = { id: string; order_number: string; status: string; supplier_id: string; production_ends_on: string | null; production_done_on: string | null };

/** What the Inventory preview shows for one product (decision 264). Read-only. */
export async function quickViewInventory(id: string): Promise<{ ok: true; data: InventoryQuickViewData } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That product could not be found." };
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: workspace.timezone });
  const pRes = await supabase.from("products").select("id, name, sku, primary_image_file_id").eq("workspace_id", ws).eq("id", id).maybeSingle();
  const p = pRes.data as { id: string; name: string; sku: string; primary_image_file_id: string | null } | null;
  if (pRes.error || !p) return { ok: false, error: "That product could not be found." };

  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const events = () => supabase.from("inventory_events");
  const [levelRes, eventRes, openedRes, lastRes, lineRes, catRes, subRes, memberships, images] = await Promise.all([
    supabase.from("inventory_levels").select("cartons_on_hand, stock_status").eq("workspace_id", ws).eq("product_id", id).maybeSingle(),
    events().select("id, event_type, cartons, created_at, receipt_line_id", { count: "exact" }).eq("workspace_id", ws).eq("product_id", id).is("voided_at", null).order("seq", { ascending: false }).limit(SHOWN),
    events().select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("product_id", id).eq("event_type", "break").is("voided_at", null).gte("created_at", since),
    events().select("created_at").eq("workspace_id", ws).eq("product_id", id).eq("event_type", "receive").order("seq", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("order_lines").select("order_id, quantity").eq("workspace_id", ws).eq("product_id", id).limit(2000),
    supabase.from("categories").select("id, name").eq("workspace_id", ws).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", ws).order("sort_order"),
    loadMemberships(supabase, ws, [id]),
    productImageUrls(supabase, ws, [{ id: p.id, primary_image_file_id: p.primary_image_file_id }]),
  ]);
  if (levelRes.error || eventRes.error) return { ok: false, error: "This product's stock could not be loaded. Try again." };
  const level = (levelRes.data as { cartons_on_hand: number; stock_status: string } | null) ?? { cartons_on_hand: 0, stock_status: "none" };

  // Orders still on their way (or waiting to start) that include this product, the ones arriving first at the top.
  const qty = new Map<string, number>();
  for (const l of (lineRes.data ?? []) as { order_id: string; quantity: number }[]) qty.set(l.order_id, (qty.get(l.order_id) ?? 0) + l.quantity);
  const orderIds = [...qty.keys()];
  const open: OrderRow[] = [];
  for (let i = 0; i < orderIds.length; i += 200) {
    const r = await supabase.from("orders").select("id, order_number, status, supplier_id, production_ends_on, production_done_on").eq("workspace_id", ws).in("status", ["pending", "in_production", "shipped"]).in("id", orderIds.slice(i, i + 200));
    open.push(...((r.data ?? []) as OrderRow[]));
  }
  const rank: Record<string, number> = { shipped: 0, in_production: 1, pending: 2 };
  open.sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || (a.production_ends_on ?? "9999").localeCompare(b.production_ends_on ?? "9999") || a.order_number.localeCompare(b.order_number));
  const supIds = [...new Set(open.map((o) => o.supplier_id))];
  const supRes = supIds.length ? await supabase.from("suppliers").select("id, name").eq("workspace_id", ws).in("id", supIds) : { data: [] };
  const supplier = new Map(((supRes.data ?? []) as { id: string; name: string }[]).map((s): [string, string] => [s.id, s.name]));

  // Which receipt and order each delivery came from.
  const rows = (eventRes.data ?? []) as EventRow[];
  const lineIds = rows.map((e) => e.receipt_line_id).filter((x): x is string => !!x);
  const rlRes = lineIds.length ? await supabase.from("inventory_receipt_lines").select("id, receipt_id").eq("workspace_id", ws).in("id", lineIds) : { data: [] };
  const receiptOfLine = new Map(((rlRes.data ?? []) as { id: string; receipt_id: string }[]).map((r): [string, string] => [r.id, r.receipt_id]));
  const receiptIds = [...new Set(receiptOfLine.values())];
  const rcRes = receiptIds.length ? await supabase.from("inventory_receipts").select("id, receipt_number, order_id").eq("workspace_id", ws).in("id", receiptIds) : { data: [] };
  const receipts = new Map(((rcRes.data ?? []) as { id: string; receipt_number: string; order_id: string }[]).map((r) => [r.id, r]));
  const fromIds = [...new Set([...receipts.values()].map((r) => r.order_id))];
  const fromRes = fromIds.length ? await supabase.from("orders").select("id, order_number").eq("workspace_id", ws).in("id", fromIds) : { data: [] };
  const orderNumber = new Map(((fromRes.data ?? []) as { id: string; order_number: string }[]).map((o): [string, string] => [o.id, o.order_number]));

  const low = level.stock_status === "reorder" || level.stock_status === "out";
  const on = low ? (await loadOnOrder(supabase, ws, [id], todayIn(workspace.timezone))).covered.get(id) : undefined;
  const last = lastRes.data as { created_at: string } | null;

  return {
    ok: true,
    data: {
      id: p.id, name: p.name, sku: p.sku, imageUrl: images.get(p.id) ?? null,
      categories: describe(memberships.get(id) ?? [], (catRes.data ?? []) as Named[], (subRes.data ?? []) as SubNamed[]).map((c) => c.label),
      stock: { cartons: level.cartons_on_hand, status: level.stock_status, ...(isCovered(on) ? { onOrder: { orderId: on.order_id, number: on.number, shipped: on.status === "shipped", late: on.late } } : {}) },
      incoming: open.filter((o) => o.status !== "pending").reduce((n, o) => n + (qty.get(o.id) ?? 0), 0),
      opened30: openedRes.count ?? 0,
      lastReceivedOn: last ? day(last.created_at) : null,
      orders: open.map((o) => ({ id: o.id, number: o.order_number, status: o.status, supplier: supplier.get(o.supplier_id) ?? "Supplier", qty: qty.get(o.id) ?? 0, endsOn: o.status === "in_production" ? (o.production_done_on ?? o.production_ends_on) : null })),
      history: cartonHistory(rows.map((e) => ({ kind: e.event_type, cartons: e.cartons, e })), level.cartons_on_hand).map(({ kind, change, after, e }) => {
        const r = e.receipt_line_id ? receipts.get(receiptOfLine.get(e.receipt_line_id) ?? "") : undefined;
        return { id: e.id, kind, change, after, on: day(e.created_at), receipt: r?.receipt_number ?? null, order: r ? orderNumber.get(r.order_id) ?? null : null };
      }),
      historyCount: eventRes.count ?? rows.length,
    },
  };
}
