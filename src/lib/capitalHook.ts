import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIn } from "@/lib/forecast";
import { refreshWorkingCapital, type Reason } from "@/lib/workingCapitalRun";

/**
 * Asks for a fresh working-capital estimate once the response has gone out (decision 210): an order was created, changed status
 * or had a payment recorded or voided. It runs after the person's save has finished, so saving never waits for the AI, and a
 * failure here never affects the save.
 */
export function queueCapitalRefresh(supabase: SupabaseClient, ws: { id: string; currency: string; timezone: string }, reason: Reason): void {
  try {
    after(async () => { await refreshWorkingCapital(supabase, ws, todayIn(ws.timezone), reason); });
  } catch (e) {
    console.error("Working capital refresh could not be queued", e instanceof Error ? e.message : e);
  }
}
