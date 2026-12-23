/**
 * Reorder soon snooze (backlog 76 slice 2, decision 248). A snooze hides a low product from "Needs an order" until a date. It is shared by the
 * team, remembers who set it, and ends early if the product was snoozed with a carton left and has since run out.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Snooze = { product_id: string; until: string; stock_at_snooze: number; by: string | null; at: string };
export const SNOOZE_CHOICES: { days: number; label: string }[] = [
  { days: 1, label: "Tomorrow" }, { days: 3, label: "3 days" }, { days: 7, label: "1 week" }, { days: 14, label: "2 weeks" }, { days: 30, label: "1 month" },
];
export const DEFAULT_SNOOZE_DAYS = 7;

/** A snooze is in force until its date, unless the product has since run out after being snoozed with stock left. */
export function snoozeActive(s: Snooze | undefined, today: string, cartonsOnHand: number): boolean {
  if (!s || s.until <= today) return false;
  if (s.stock_at_snooze > 0 && cartonsOnHand <= 0) return false;
  return true;
}

export async function loadSnoozes(supabase: SupabaseClient, ws: string): Promise<Map<string, Snooze>> {
  const out = new Map<string, Snooze>();
  const r = await supabase.from("reorder_snoozes").select("product_id, snoozed_until, stock_at_snooze, snoozed_by_name, snoozed_at").eq("workspace_id", ws).limit(5000);
  if (r.error) return out; // not set up in this database yet: nothing is snoozed
  for (const x of (r.data ?? []) as { product_id: string; snoozed_until: string; stock_at_snooze: number | string; snoozed_by_name: string | null; snoozed_at: string }[]) {
    out.set(x.product_id, { product_id: x.product_id, until: x.snoozed_until, stock_at_snooze: Number(x.stock_at_snooze), by: x.snoozed_by_name, at: x.snoozed_at });
  }
  return out;
}
