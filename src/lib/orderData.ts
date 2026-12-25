import type { CycleSource, ShippingSettings } from "@/lib/orderBoard";
import type { SupabaseClient } from "@supabase/supabase-js";
import { orderTotals, type OrderTotals } from "@/lib/totals";
import { STATUS_LABEL, type OrderStatus } from "@/lib/format";
import { chunk, searchWords } from "@/lib/paging";
import { matchesSearch } from "@/lib/liveSearch";

export type OrderFinance = {
  id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string; supplier_name: string;
  tracking_url: string | null; production_ends_on: string | null; delivered_on: string | null; cycle_started_on: string | null; production_done_on: string | null; arrival_set_on: string | null; totals: OrderTotals;
  /** Names of the documents attached to the order (backlog 61), newest first. Only the Orders list loads them. */
  documents?: string[];
  /** The names and SKUs of the products on the order, lower case, so the Orders list can filter by product as you type (decision 212). Only the Orders list loads it. */
  product_text?: string;
  /** The supplier's own invoice number, when one is recorded, so the Orders list can be searched by it (decision 293). */
  supplier_invoice_number?: string;
  /** The products on the order with quantity and cost, for the board's detail drawer (decision 214). Loaded with `withProducts`. */
  items?: { name: string; sku: string; qty: number; unit_cost: number }[];
};

type Row = { order_id: string };
const group = <T extends Row>(rows: T[]): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const r of rows) { const a = m.get(r.order_id); if (a) a.push(r); else m.set(r.order_id, [r]); }
  return m;
};

/** Every row of a table for the given orders, fetched in small groups of order ids and in pages of 1,000 so nothing is cut off. */
async function rowsForOrders<T>(supabase: SupabaseClient, table: string, columns: string, ws: string, ids: string[]): Promise<T[]> {
  const out: T[] = [];
  for (const ids50 of chunk(ids, 50)) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(table).select(columns).eq("workspace_id", ws).in("order_id", ids50).order("id").range(from, from + 999);
      if (error || !data) break;
      out.push(...(data as unknown as T[]));
      if (data.length < 1000) break;
    }
  }
  return out;
}


const PRODUCT_ORDER_CAP = 150; // how many orders one searched word may match through a product (keeps the filter short enough to send)

/**
 * The ids of the orders that contain a product matching a typed word (name, SKU or barcode, the same fuzzy search as the product
 * lists). When a word matches more than the cap, the newest orders are kept (decision 212).
 */
async function ordersWithProduct(supabase: SupabaseClient, ws: string, word: string): Promise<string[]> {
  const found = await supabase.rpc("search_products", { p_workspace: ws, p_query: word, p_limit: 200, p_offset: 0, p_archived: "all" });
  const productIds = ((found.data ?? []) as { id: string }[]).map((p) => p.id);
  if (found.error || productIds.length === 0) return [];
  const orderIds = new Set<string>();
  for (const part of chunk(productIds, 50)) {
    const { data } = await supabase.from("order_lines").select("order_id").eq("workspace_id", ws).in("product_id", part).limit(1000);
    for (const r of (data ?? []) as { order_id: string }[]) orderIds.add(r.order_id);
  }
  const ids = [...orderIds];
  if (ids.length <= PRODUCT_ORDER_CAP) return ids;
  const dated: { id: string; order_date: string }[] = [];
  for (const part of chunk(ids, 100)) {
    const { data } = await supabase.from("orders").select("id, order_date").eq("workspace_id", ws).in("id", part);
    dated.push(...((data ?? []) as { id: string; order_date: string }[]));
  }
  return dated.sort((a, b) => b.order_date.localeCompare(a.order_date)).slice(0, PRODUCT_ORDER_CAP).map((o) => o.id);
}

/**
 * Each order's supplier invoice number, newest order first (decision 293). Read from the orders table and matched here rather than
 * in the filter: a sorted list reads a view that does not carry it, and this way "INV-2041" is also found by typing "inv2041".
 */
async function invoiceNumbers(supabase: SupabaseClient, ws: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("orders").select("id, supplier_invoice_number").eq("workspace_id", ws).not("supplier_invoice_number", "is", null)
      .order("order_date", { ascending: false }).order("id").range(from, from + 999);
    if (error || !data) break;
    for (const r of data as { id: string; supplier_invoice_number: string }[]) out.set(r.id, r.supplier_invoice_number);
    if (data.length < 1000) break;
  }
  return out;
}

/** The name and SKU of every product on the given orders, joined into one lower-case string per order (decision 212). */
async function productTexts(supabase: SupabaseClient, ws: string, lines: Map<string, { product_id?: string; quantity?: number; unit_cost?: number | string }[]>): Promise<{ text: Map<string, string>; items: Map<string, NonNullable<OrderFinance["items"]>> }> {
  const productIds = [...new Set([...lines.values()].flat().map((l) => l.product_id).filter((x): x is string => !!x))];
  const info = new Map<string, { name: string; sku: string }>();
  for (const part of chunk(productIds, 50)) {
    const { data } = await supabase.from("products").select("id, name, sku").eq("workspace_id", ws).in("id", part);
    for (const p of (data ?? []) as { id: string; name: string; sku: string }[]) info.set(p.id, { name: p.name, sku: p.sku });
  }
  const text = new Map<string, string>();
  const items = new Map<string, NonNullable<OrderFinance["items"]>>();
  for (const [orderId, ls] of lines) {
    text.set(orderId, [...new Set(ls.map((l) => info.get(l.product_id ?? "")).filter((x): x is { name: string; sku: string } => !!x).map((p) => `${p.name} ${p.sku}`.toLowerCase()))].join(" "));
    items.set(orderId, ls.flatMap((l) => { const p = info.get(l.product_id ?? ""); return p ? [{ name: p.name, sku: p.sku, qty: Number(l.quantity ?? 0), unit_cost: Number(l.unit_cost ?? 0) }] : []; }));
  }
  return { text, items };
}

/** The names of each order's documents (not removed ones), newest first, for the file indicator on the Orders list (decision 147). */
async function documentNames(supabase: SupabaseClient, ws: string, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const ids50 of chunk(ids, 50)) {
    const { data } = await supabase.from("files").select("order_id, original_name").eq("workspace_id", ws).eq("purpose", "order_document").is("removed_at", null)
      .in("order_id", ids50).order("created_at", { ascending: false }).limit(1000);
    for (const f of (data ?? []) as { order_id: string; original_name: string }[]) { const a = out.get(f.order_id); if (a) a.push(f.original_name); else out.set(f.order_id, [f.original_name]); }
  }
  return out;
}

type Opts = { status?: string; search?: string; supplierId?: string; limit?: number; offset?: number; withProducts?: boolean; sort?: { key: string; dir: "asc" | "desc" } | null };

/** The orders_list column each sortable title on the Orders list sorts by (decision 136). */
export const ORDER_SORT_COLUMN: Record<string, string> = {
  order: "order_number", date: "order_date", products: "product_count", supplier: "supplier_name", status: "status", cycle: "cycle_days", est: "completion_on", total: "grand_total", balance: "balance",
};

/**
 * Loads orders with money totals worked out by the shared rules in totals.ts. With no options it loads up to 500 of the
 * newest (for the home page). The Orders list asks for one page at a time (decision 100): `status` and `search` are applied
 * in the database, every typed word has to match the order number, supplier invoice number, supplier name, product, status or date, and the lines, freight
 * and payments are fetched only for the orders on that page. `total` is the number of orders that match.
 */
export async function loadOrdersPage(supabase: SupabaseClient, ws: string, opts: Opts = {}): Promise<{ orders: OrderFinance[]; total: number }> {
  const limit = opts.limit ?? 500, offset = opts.offset ?? 0;
  const suppliersRes = await supabase.from("suppliers").select("id, name").eq("workspace_id", ws);
  const suppliers = (suppliersRes.data ?? []) as { id: string; name: string }[];
  const names = new Map<string, string>(suppliers.map((s): [string, string] => [s.id, s.name]));

  const invoices = await invoiceNumbers(supabase, ws);

  // A sorted list reads the orders_list view (it carries the supplier name, totals and cycle days to sort by); the normal order reads the table.
  const sortCol = opts.sort ? ORDER_SORT_COLUMN[opts.sort.key] : undefined;
  let query = supabase.from(sortCol ? "orders_list" : "orders").select("id, order_number, order_date, status, supplier_id, tracking_url, production_ends_on, delivered_on, cycle_started_on, production_done_on, arrival_set_on", { count: "exact" }).eq("workspace_id", ws);
  if (opts.status && opts.status !== "all") query = query.eq("status", opts.status);
  if (opts.supplierId) query = query.eq("supplier_id", opts.supplierId); // one supplier's order history (decision 121)
  for (const w of searchWords(opts.search ?? "")) {
    const parts = [`order_number.ilike.*${w}*`];
    const sup = suppliers.filter((s) => s.name.toLowerCase().includes(w)).map((s) => s.id);
    if (sup.length) parts.push(`supplier_id.in.(${sup.join(",")})`);
    const sts = (Object.keys(STATUS_LABEL) as OrderStatus[]).filter((k) => STATUS_LABEL[k].toLowerCase().includes(w) || k.replace(/_/g, " ").includes(w));
    if (sts.length) parts.push(`status.in.(${sts.join(",")})`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(w)) parts.push(`order_date.eq.${w}`);
    const viaProduct = await ordersWithProduct(supabase, ws, w);
    const viaInvoice = [...invoices].filter(([, n]) => matchesSearch(n.toLowerCase(), w)).slice(0, PRODUCT_ORDER_CAP).map(([id]) => id);
    const viaIds = [...new Set([...viaProduct, ...viaInvoice])];
    if (viaIds.length) parts.push(`id.in.(${viaIds.join(",")})`);
    query = query.or(parts.join(",")); // each .or() is ANDed with the others, so every word must match something
  }
  if (sortCol && opts.sort) query = query.order(sortCol, { ascending: opts.sort.dir === "asc", nullsFirst: false });
  const ordersRes = await query.order("order_date", { ascending: false }).order("id").range(offset, offset + limit - 1);
  if (ordersRes.error) throw new Error(`Could not load orders: ${ordersRes.error.message}`);
  type O = Omit<OrderFinance, "supplier_name" | "totals">;
  const rows = (ordersRes.data ?? []) as O[];
  const ids = rows.map((o) => o.id);
  const [linesAll, freightAll, paysAll] = await Promise.all([
    rowsForOrders<Row & { product_id: string; quantity: number; unit_cost: number | string }>(supabase, "order_lines", "id, order_id, product_id, quantity, unit_cost", ws, ids),
    rowsForOrders<Row & { amount: number | string }>(supabase, "order_freight_charges", "id, order_id, amount", ws, ids),
    rowsForOrders<Row & { type: string; amount: number | string; voided_at: string | null }>(supabase, "payments", "id, order_id, type, amount, voided_at", ws, ids),
  ]);
  const lines = group(linesAll), freight = group(freightAll), pays = group(paysAll);
  const docs = await documentNames(supabase, ws, ids);
  const prodText = opts.withProducts ? await productTexts(supabase, ws, lines) : null;
  return {
    total: ordersRes.count ?? rows.length,
    orders: rows.map((o) => ({
      ...o,
      supplier_name: names.get(o.supplier_id) ?? "—",
      totals: orderTotals(lines.get(o.id) ?? [], freight.get(o.id) ?? [], pays.get(o.id) ?? []),
      documents: docs.get(o.id) ?? [],
      supplier_invoice_number: invoices.get(o.id) ?? "",
      ...(prodText ? { product_text: prodText.text.get(o.id) ?? "", items: prodText.items.get(o.id) ?? [] } : {}),
    })),
  };
}

/** The newest orders with their totals, for the home page. */
export async function loadOrders(supabase: SupabaseClient, ws: string): Promise<OrderFinance[]> {
  return (await loadOrdersPage(supabase, ws)).orders;
}

/** Each supplier's shipping-time settings (decision 297). Before that database update there are no defaults. */
export async function loadShippingSettings(supabase: SupabaseClient, ws: string): Promise<ShippingSettings[]> {
  const res = await supabase.from("suppliers").select("id, default_ship_days, use_actual_shipping").eq("workspace_id", ws).limit(2000);
  if (!res.error) return (res.data ?? []) as ShippingSettings[];
  const ids = await supabase.from("suppliers").select("id").eq("workspace_id", ws).limit(2000);
  return ((ids.data ?? []) as { id: string }[]).map((s) => ({ id: s.id, default_ship_days: null, use_actual_shipping: true }));
}

/**
 * Adds what an estimate needs beyond the order list (decisions 298 and 299): the day a typed arrival date was entered, and the
 * arrival saved when the order was delivered. Read on their own, so pages still open before the columns exist.
 */
export async function addEstimateDates(supabase: SupabaseClient, ws: string, orders: EstimateRow[]): Promise<void> {
  for (const col of ["arrival_typed_on", "delivered_estimate_on"] as const) {
    const ids = orders.filter((o) => (col === "arrival_typed_on" ? o.arrival_set_on : o.delivered_on)).map((o) => o.id);
    for (let i = 0; i < ids.length; i += 200) {
      const res = await supabase.from("orders").select(`id, ${col}`).eq("workspace_id", ws).in("id", ids.slice(i, i + 200));
      if (res.error) break;
      const found = new Map(((res.data ?? []) as unknown as ({ id: string } & Record<string, string | null>)[]).map((r) => [r.id, r[col]]));
      for (const o of orders) if (found.has(o.id)) o[col] = found.get(o.id) ?? null;
    }
  }
  // Shipping days kept for estimates that have already passed (decision 300).
  const open = orders.filter((o) => !o.delivered_on).map((o) => o.id);
  for (let i = 0; i < open.length; i += 200) {
    const res = await supabase.from("order_ship_freezes").select("order_id, ship_on, days").eq("workspace_id", ws).in("order_id", open.slice(i, i + 200));
    if (res.error) break;
    const found = new Map(((res.data ?? []) as { order_id: string; ship_on: string; days: number }[]).map((r) => [r.order_id, r]));
    for (const o of orders) { const f = found.get(o.id); if (f) { o.frozen_ship_on = f.ship_on; o.frozen_ship_days = f.days; } }
  }
}
type EstimateRow = { id: string; arrival_set_on?: string | null; delivered_on?: string | null; arrival_typed_on?: string | null; delivered_estimate_on?: string | null; frozen_ship_on?: string | null; frozen_ship_days?: number | null };

/** Delivered orders, for each supplier's typical cycle (decision 242): what an arrival estimate is worked out from. */
export async function loadCycleHistory(supabase: SupabaseClient, ws: string): Promise<CycleSource[]> {
  const res = await supabase.from("orders").select("supplier_id, order_date, cycle_started_on, production_done_on, delivered_on, status").eq("workspace_id", ws).eq("status", "delivered").not("delivered_on", "is", null).limit(2000);
  return (res.data ?? []) as CycleSource[];
}
