"use server";

import { isCovered, loadOnOrder } from "@/lib/onOrder";
import { loadSnoozes, snoozeActive } from "@/lib/snooze";
import { requireWorkspace } from "@/lib/workspace";
import { loadOrders } from "@/lib/orderData";
import { todayIn } from "@/lib/forecast";
import { SUMMARY_MODEL_DEFAULT, SYSTEM_PROMPT, buildFacts, parseInsights, type Insight } from "@/lib/aiSummary";
import type { TaskRow } from "@/lib/tasks";

export type SummaryResult = { ok: true; insights: Insight[]; generatedAt: string } | { ok: false; error: string };

const REFRESH_GAP_MS = 2 * 60 * 1000; // the Refresh button waits two minutes between calls, to keep the cost small
const CALL_TIMEOUT_MS = 40_000;

/**
 * Writes (or refreshes) today's AI Daily summary for the current workspace (decision 181). Returns today's saved summary when
 * there is one and `force` is off. The AI is sent business figures only; the answer is checked before it is saved or shown.
 */
export async function generateSummary(force: boolean): Promise<SummaryResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "The AI summary is not switched on." };
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const today = todayIn(workspace.timezone);

  const cached = await supabase.from("daily_summaries").select("insights, generated_at").eq("workspace_id", ws).eq("summary_date", today).maybeSingle();
  if (cached.error) return { ok: false, error: "The AI summary is not set up in this database yet." };
  if (cached.data) {
    const age = Date.now() - new Date(cached.data.generated_at as string).getTime();
    if (!force) return { ok: true, insights: cached.data.insights as Insight[], generatedAt: cached.data.generated_at as string };
    if (age < REFRESH_GAP_MS) return { ok: false, error: "Refreshed a moment ago. Try again in a minute or two." };
  }

  const [orders, projRes, levelsRes, receiptsRes, productsRes, tasksRes] = await Promise.all([
    loadOrders(supabase, ws),
    supabase.from("projected_payments").select("order_id, due_on, balance_due").eq("workspace_id", ws),
    supabase.from("inventory_levels").select("product_id, cartons_on_hand, stock_status").eq("workspace_id", ws),
    supabase.from("inventory_receipt_summaries").select("order_id").eq("workspace_id", ws),
    supabase.from("products").select("id, name").eq("workspace_id", ws).limit(2000),
    supabase.from("tasks").select("title, status").eq("workspace_id", ws).eq("status", "open").limit(50),
  ]);
  const received = new Set(((receiptsRes.data ?? []) as { order_id: string }[]).map((r) => r.order_id));
  const names = new Map<string, string>(((productsRes.data ?? []) as { id: string; name: string }[]).map((p): [string, string] => [p.id, p.name]));
  // Low products already covered by an In production or Shipped order are not "to reorder" (decision 218).
  const lowIds = ((levelsRes.data ?? []) as { product_id: string; stock_status: string }[]).filter((l) => l.stock_status === "reorder" || l.stock_status === "out").map((l) => l.product_id);
  const onOrder = await loadOnOrder(supabase, ws, lowIds, today);
  const snoozes = await loadSnoozes(supabase, ws);
  const { facts, keys } = buildFacts({
    today, currency: workspace.currency,
    orders: orders.map((o) => ({
      id: o.id, order_number: o.order_number, supplier_id: o.supplier_id, supplier_name: o.supplier_name, status: o.status, order_date: o.order_date,
      production_ends_on: o.production_ends_on, delivered_on: o.delivered_on, cycle_started_on: o.cycle_started_on, production_done_on: o.production_done_on,
      grand: o.totals.grand, paid: o.totals.paid, net: o.totals.net, freightRecorded: o.totals.basis !== "unrecorded", received: received.has(o.id),
    })),
    due: ((projRes.data ?? []) as { order_id: string; due_on: string; balance_due: number }[]).map((d) => ({ order_id: d.order_id, due_on: d.due_on, balance_due: Number(d.balance_due) })),
    reorder: ((levelsRes.data ?? []) as { product_id: string; cartons_on_hand: number; stock_status: string }[])
      .filter((l) => (l.stock_status === "reorder" || l.stock_status === "out") && !isCovered(onOrder.covered.get(l.product_id)) && !snoozeActive(snoozes.get(l.product_id), today, l.cartons_on_hand))
      .map((l) => ({ product_id: l.product_id, name: names.get(l.product_id) ?? "A product", cartons: l.cartons_on_hand, status: l.stock_status })),
    openTasks: ((tasksRes.data ?? []) as Pick<TaskRow, "title">[]).map((t) => t.title),
  });

  const model = process.env.ANTHROPIC_MODEL || SUMMARY_MODEL_DEFAULT;
  let text = "";
  let stop = "";
  let blocks = "";
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 6000, system: SYSTEM_PROMPT, messages: [{ role: "user", content: `<data>\n${JSON.stringify(facts)}\n</data>` }] }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error("AI summary call failed", res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: "The AI summary is not available right now." };
    }
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; stop_reason?: string };
    text = (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    stop = body.stop_reason ?? "";
    blocks = (body.content ?? []).map((c) => c.type).join(",");
  } catch (e) {
    console.error("AI summary call error", e instanceof Error ? e.message : e);
    return { ok: false, error: "The AI summary is not available right now." };
  }
  const insights = parseInsights(text, keys);
  if (!insights) {
    console.error("AI summary reply was not usable", { stop, blocks, model, head: text.slice(0, 300) });
    // A short reason, so the card says what went wrong without anyone needing the server log
    const why = stop === "max_tokens" ? "the reply was cut off" : stop === "refusal" ? "the AI declined" : !text.trim() ? "the reply had no text" : "the reply was not in the expected form";
    return { ok: false, error: `The AI summary could not be written this time (${why}).` };
  }
  const generatedAt = new Date().toISOString();
  const saved = await supabase.from("daily_summaries").upsert({ workspace_id: ws, summary_date: today, insights, model, generated_at: generatedAt }, { onConflict: "workspace_id,summary_date" });
  if (saved.error) console.error("AI summary could not be saved", saved.error.message); // still show it this time
  return { ok: true, insights, generatedAt };
}
