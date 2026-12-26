import type { SupabaseClient } from "@supabase/supabase-js";
import { isoAdd, todayIn } from "@/lib/forecast";
import { orderPace, transitTimes, type ShippingSettings } from "@/lib/orderBoard";
import { addEstimateDates, loadCycleHistory, loadShippingSettings } from "@/lib/orderData";

/** A question a save needs answered before it goes ahead: the answer is sent back in `field` as "update" or "keep". */
export type Ask = { heading: string; body: string; yes: string; no: string; field: string };

/**
 * A supplier's orders that are past their estimated arrival and would get another date under new shipping settings
 * (decision 301). `changedOnly` skips the check when the settings are the same as before.
 */
export async function passedOrders(supabase: SupabaseClient, ws: { id: string; timezone: string }, supplierId: string, next: Omit<ShippingSettings, "id">, changedOnly: boolean): Promise<string[]> {
  const now = (await loadShippingSettings(supabase, ws.id)).find((s) => s.id === supplierId);
  if (!now || (changedOnly && now.default_ship_days === next.default_ship_days && now.use_actual_shipping === next.use_actual_shipping)) return [];
  const res = await supabase.from("orders").select("id, status, order_date, cycle_started_on, delivered_on, production_ends_on, production_done_on, arrival_set_on")
    .eq("workspace_id", ws.id).eq("supplier_id", supplierId).in("status", ["in_production", "shipped"]).limit(500);
  type Row = { id: string; status: string; order_date: string; cycle_started_on: string | null; delivered_on: string | null; production_ends_on: string | null; production_done_on: string | null; arrival_set_on: string | null; frozen_ship_on?: string | null; frozen_ship_days?: number | null };
  const orders = (res.data ?? []) as Row[];
  if (orders.length === 0) return [];
  await addEstimateDates(supabase, ws.id, orders);
  const history = await loadCycleHistory(supabase, ws.id);
  const before = transitTimes([now], history).get(supplierId) ?? null;
  const after = transitTimes([{ id: supplierId, ...next }], history).get(supplierId);
  if (!before || !after) return [];
  const today = todayIn(ws.timezone);
  return orders.filter((o) => {
    const pace = orderPace(o, today, null, before);
    if (pace.basis === "set") return false; // a typed date that still stands is not affected by supplier settings
    const arrival = pace.arrival;
    const shipOn = o.production_done_on ?? o.production_ends_on;
    return !!arrival && !!shipOn && arrival < today && isoAdd(shipOn, after.days) !== arrival;
  }).map((o) => o.id);
}

export const passedQuestion = (n: number): Ask => ({
  heading: n === 1 ? "1 order is past its estimated arrival. Update it too?" : `${n} orders are past their estimated arrival. Update them too?`,
  body: "Orders that are not due yet update either way.",
  yes: n === 1 ? "Update it" : "Update them",
  no: n === 1 ? "Keep its date" : "Keep their dates",
  field: "passed_dates",
});
