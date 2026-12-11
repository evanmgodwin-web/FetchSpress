import type { SupabaseClient } from "@supabase/supabase-js";
import { orderTotals, type OrderTotals } from "@/lib/totals";
import type { OrderStatus } from "@/lib/format";

export type OrderFinance = {
  id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string; supplier_name: string;
  tracking_url: string | null; production_ends_on: string | null; delivered_on: string | null; totals: OrderTotals;
};

type Row = { order_id: string };
const group = <T extends Row>(rows: T[]): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const r of rows) { const a = m.get(r.order_id); if (a) a.push(r); else m.set(r.order_id, [r]); }
  return m;
};

/** Loads a workspace's orders with money totals worked out by the shared rules in totals.ts. */
export async function loadOrders(supabase: SupabaseClient, ws: string): Promise<OrderFinance[]> {
  const [ordersRes, suppliersRes, linesRes, freightRes, paymentsRes] = await Promise.all([
    supabase.from("orders").select("id, order_number, order_date, status, supplier_id, tracking_url, production_ends_on, delivered_on").eq("workspace_id", ws).order("order_date", { ascending: false }).limit(500),
    supabase.from("suppliers").select("id, name").eq("workspace_id", ws),
    supabase.from("order_lines").select("order_id, quantity, unit_cost").eq("workspace_id", ws).limit(10000),
    supabase.from("order_freight_charges").select("order_id, amount").eq("workspace_id", ws).limit(5000),
    supabase.from("payments").select("order_id, type, amount, voided_at").eq("workspace_id", ws).limit(10000),
  ]);
  if (ordersRes.error) throw new Error(`Could not load orders: ${ordersRes.error.message}`);
  const names = new Map<string, string>(((suppliersRes.data ?? []) as { id: string; name: string }[]).map((s): [string, string] => [s.id, s.name]));
  const lines = group((linesRes.data ?? []) as (Row & { quantity: number; unit_cost: number | string })[]);
  const freight = group((freightRes.data ?? []) as (Row & { amount: number | string })[]);
  const pays = group((paymentsRes.data ?? []) as (Row & { type: string; amount: number | string; voided_at: string | null })[]);
  type O = Omit<OrderFinance, "supplier_name" | "totals">;
  return ((ordersRes.data ?? []) as O[]).map((o) => ({
    ...o,
    supplier_name: names.get(o.supplier_id) ?? "—",
    totals: orderTotals(lines.get(o.id) ?? [], freight.get(o.id) ?? [], pays.get(o.id) ?? []),
  }));
}
