/**
 * Reorder soon, "On order" state (backlog 76 slice 1, decision 218). A product that is low on stock stays flagged until it is received,
 * but once an order that includes it is In production (or Shipped) it is no longer something to do: it is "On order". A Pending order
 * changes nothing (it has not started), it is only mentioned so the product is not ordered twice. An In production order that has run
 * past its ready date still covers the product, but it is marked late: the thing to do is follow up with the supplier, not place a new
 * order, so the product stays "on order" and is shown first with a Late warning. All of it is worked out from the orders; nothing is stored.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { addEstimateDates, loadCycleHistory, loadShippingSettings } from "./orderData";
import { orderPace, transitTimes } from "./orderBoard";

export type OnOrder = { order_id: string; number: string; status: "in_production" | "shipped"; endsOn: string | null; late: boolean; ready?: boolean; arrivalOn?: string | null };
export type PendingOrder = { order_id: string; number: string };
export type OnOrderInfo = { covered: Map<string, OnOrder>; pending: Map<string, PendingOrder> };

const chunks = <T,>(a: T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

/** A product counts as on order (and off the "needs an order" list) while an open order covers it, late or not. */
export const isCovered = (o: OnOrder | undefined): o is OnOrder => !!o;

export async function loadOnOrder(supabase: SupabaseClient, ws: string, productIds: string[], today: string): Promise<OnOrderInfo> {
  const covered = new Map<string, OnOrder>();
  const pending = new Map<string, PendingOrder>();
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return { covered, pending };
  const lines: { order_id: string; product_id: string }[] = [];
  for (const c of await Promise.all(chunks(ids, 100).map((c) => supabase.from("order_lines").select("order_id, product_id").eq("workspace_id", ws).in("product_id", c).limit(5000)))) {
    if (!c.error) lines.push(...((c.data ?? []) as typeof lines));
  }
  const orderIds = [...new Set(lines.map((l) => l.order_id))];
  if (orderIds.length === 0) return { covered, pending };
  type Row = { id: string; order_number: string; status: string; order_date: string; cycle_started_on: string | null; supplier_id: string; delivered_on: string | null; production_ends_on: string | null; production_done_on: string | null; arrival_set_on: string | null; arrival_typed_on?: string | null; frozen_ship_on?: string | null; frozen_ship_days?: number | null };
  const orders = new Map<string, Row>();
  for (const c of await Promise.all(chunks(orderIds, 100).map((c) => supabase.from("orders").select("id, order_number, status, order_date, cycle_started_on, supplier_id, delivered_on, production_ends_on, production_done_on, arrival_set_on").eq("workspace_id", ws).in("status", ["pending", "in_production", "shipped"]).in("id", c)))) {
    if (!c.error) for (const o of (c.data ?? []) as Row[]) orders.set(o.id, o);
  }
  // The same estimated arrival the Orders pages show, so an order past it is late here too (decision 305).
  const open = [...orders.values()].filter((o) => o.status !== "pending");
  let transit: ReturnType<typeof transitTimes> = new Map();
  if (open.length) {
    const [settings, history] = await Promise.all([loadShippingSettings(supabase, ws), loadCycleHistory(supabase, ws), addEstimateDates(supabase, ws, open)]);
    transit = transitTimes(settings, history);
  }
  for (const l of lines) {
    const o = orders.get(l.order_id);
    if (!o) continue;
    if (o.status === "pending") { if (!pending.has(l.product_id)) pending.set(l.product_id, { order_id: o.id, number: o.order_number }); continue; }
    const pace = orderPace(o, today, null, transit.get(o.supplier_id) ?? null);
    const next: OnOrder = {
      order_id: o.id, number: o.order_number, status: o.status as OnOrder["status"], endsOn: o.production_done_on ?? o.production_ends_on, ready: o.status === "in_production" && !!o.production_done_on,
      arrivalOn: pace.arrival,
      late: pace.overdue > 0 || (o.status === "in_production" && !o.production_done_on && !!o.production_ends_on && o.production_ends_on < today),
    };
    const cur = covered.get(l.product_id);
    // The order that will arrive first wins: a shipped one, then a not-late one, then the earliest ready date.
    const rank = (x: OnOrder) => (x.status === "shipped" ? 0 : x.late ? 2 : 1);
    if (!cur || rank(next) < rank(cur) || (rank(next) === rank(cur) && (next.endsOn ?? "9999") < (cur.endsOn ?? "9999"))) covered.set(l.product_id, next);
  }
  return { covered, pending };
}

/** "In production · ships Jan 5" style line for a product that is on order. */
export function onOrderNote(o: OnOrder, fmtDate: (iso: string) => string): string {
  if (o.late) {
    // Past the estimated arrival says so; otherwise it is the estimated ship date that has passed.
    const due = o.status === "shipped" || o.ready ? o.arrivalOn : o.endsOn;
    return `${o.status === "shipped" ? "Shipped, late" : "Late"}, was due ${due ? fmtDate(due) : "earlier"}`;
  }
  if (o.status === "shipped") return "Shipped, on its way";
  if (o.ready) return "Ready to ship";
  return o.endsOn ? `In production · ready ${fmtDate(o.endsOn)}` : "In production";
}
