import type { SupabaseClient } from "@supabase/supabase-js";
import { loadOrders } from "@/lib/orderData";
import { averageCycle, isoAdd, ms } from "@/lib/forecast";
import { money as fmtMoney } from "@/lib/format";
import { SUMMARY_MODEL_DEFAULT } from "@/lib/aiSummary";
import {
  asApproach, CAPITAL_SYSTEM_PROMPT, baselineEstimate, buildCapitalFacts, formulaFinal, monthsBack, parseCapitalReply,
  type Approach, type Baseline, type CapitalInput, type Final, type Narrative, type SkuIn,
} from "@/lib/workingCapital";

/**
 * Works out, saves and returns a working-capital estimate for a workspace (decision 210). Server only; not a server action, so
 * it can be called from other actions (an order was created, changed or paid) and from the Finances page. The AI step is
 * optional: with no key, or if the call fails, the formula number is saved and shown instead.
 */
export type Reason = "order_created" | "order_status" | "payment" | "manual" | "first_view" | "approach";
export type StoredEstimate = {
  id: string; created_at: string; reason: string; approach: Approach; source: "ai" | "formula"; model: string | null; currency: string;
  recommended: number; low: number; high: number; baseline: number; per_new_sku: number; skus: number; narrative: Narrative;
};
export const ESTIMATE_COLUMNS = "id, created_at, reason, approach, source, model, currency, recommended, low, high, baseline, per_new_sku, skus, narrative";

const CALL_TIMEOUT_MS = 40_000;
const MAX_ORDERS = 400;

type Ws = { id: string; currency: string; timezone: string };
const num = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));

async function allRows<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, cap = 6000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error || !data) break;
    out.push(...(data as T[]));
    if ((data as unknown[]).length < 1000) break;
  }
  return out;
}

const median = (a: number[]): number | null => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Reads everything the estimate needs from the database. */
export async function loadCapitalInput(supabase: SupabaseClient, ws: Ws, today: string): Promise<CapitalInput> {
  const [orders, products, prices, proj] = await Promise.all([
    loadOrders(supabase, ws.id),
    allRows<{ id: string; msrp: number | string | null }>((a, b) => supabase.from("products").select("id, msrp").eq("workspace_id", ws.id).is("archived_at", null).order("id").range(a, b)),
    allRows<{ product_id: string; current_unit_cost: number | string; use_for_margin: boolean }>((a, b) => supabase.from("supplier_products").select("product_id, current_unit_cost, use_for_margin").eq("workspace_id", ws.id).is("archived_at", null).order("id").range(a, b)),
    supabase.from("projected_payments").select("order_id, due_on, balance_due").eq("workspace_id", ws.id),
  ]);
  const live = orders.filter((o) => o.status !== "canceled");

  // Order lines of the most recent orders, to see what each product costs to restock and how often it is ordered.
  const recent = [...live].sort((x, y) => y.order_date.localeCompare(x.order_date)).slice(0, MAX_ORDERS);
  const dateOf = new Map(recent.map((o) => [o.id, o.order_date]));
  type Line = { product_id: string; order_id: string; quantity: number; unit_cost: number | string };
  const lines: Line[] = [];
  const ids = recent.map((o) => o.id);
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    lines.push(...await allRows<Line>((a, b) => supabase.from("order_lines").select("product_id, order_id, quantity, unit_cost").eq("workspace_id", ws.id).in("order_id", part).order("id").range(a, b), 5000));
  }
  const byProduct = new Map<string, { date: string; value: number; qty: number }[]>();
  for (const l of lines) {
    const date = dateOf.get(l.order_id); if (!date) continue;
    const a = byProduct.get(l.product_id) ?? []; a.push({ date, value: num(l.quantity) * num(l.unit_cost), qty: num(l.quantity) }); byProduct.set(l.product_id, a);
  }
  const cost = new Map<string, number>();
  const chosen = new Set<string>();
  for (const p of prices) {
    const c = num(p.current_unit_cost); if (!(c > 0)) continue;
    if (p.use_for_margin) { cost.set(p.product_id, c); chosen.add(p.product_id); } else if (!chosen.has(p.product_id) && !cost.has(p.product_id)) cost.set(p.product_id, c);
  }
  const skus: SkuIn[] = products.map((p) => {
    const hist = (byProduct.get(p.id) ?? []).sort((x, y) => y.date.localeCompare(x.date));
    const last3 = hist.slice(0, 3).filter((h) => h.value > 0);
    const qty3 = last3.reduce((n, h) => n + h.qty, 0);
    const dates = [...new Set(hist.map((h) => h.date))].sort();
    const gaps: number[] = [];
    for (let k = 1; k < dates.length; k++) gaps.push((ms(dates[k]) - ms(dates[k - 1])) / 864e5);
    return {
      id: p.id, msrp: p.msrp === null || p.msrp === undefined ? null : num(p.msrp) || null, unitCost: cost.get(p.id) ?? null,
      paidUnitCost: qty3 > 0 ? last3.reduce((n, h) => n + h.value, 0) / qty3 : null,
      recentRestock: last3.length ? last3.reduce((n, h) => n + h.value, 0) / last3.length : null,
      intervalDays: gaps.length ? gaps.reduce((n, g) => n + g, 0) / gaps.length : null,
    };
  });

  const cut90 = isoAdd(today, -90);
  const last90 = live.filter((o) => o.order_date >= cut90);
  const months = monthsBack(today, 6);
  const monthly = months.map((m) => live.filter((o) => o.order_date.startsWith(m)).reduce((n, o) => n + o.totals.grand, 0));
  const cyc = averageCycle(live.filter((o) => o.status === "delivered").map((o) => ({ order_date: o.order_date, cycle_started_on: o.cycle_started_on, delivered_on: o.delivered_on, status: o.status })));
  const due = ((proj.data ?? []) as { order_id: string; due_on: string; balance_due: number | string }[]).filter((d) => live.some((o) => o.id === d.order_id));
  const sumDue = (to: string) => due.filter((d) => d.due_on <= to).reduce((n, d) => n + num(d.balance_due), 0);
  return {
    today, currency: ws.currency, skus,
    medianQty: median(lines.map((l) => num(l.quantity)).filter((q) => q > 0)),
    cycleDays: cyc ? cyc.days : null,
    spend90: last90.reduce((n, o) => n + o.totals.grand, 0), orders90: last90.length, monthlySpend: monthly,
    dueNext30: sumDue(isoAdd(today, 30)), dueNext60: sumDue(isoAdd(today, 60)),
    overdue: due.filter((d) => d.due_on < today).reduce((n, d) => n + num(d.balance_due), 0),
    outstanding: live.reduce((n, o) => n + Math.max(o.totals.net, 0), 0), ordersTotal: live.length,
  };
}

async function askModel(facts: unknown, b: Baseline): Promise<{ final: Final; model: string } | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || !b.ok) return null;
  const model = process.env.ANTHROPIC_MODEL || SUMMARY_MODEL_DEFAULT;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 3000, system: CAPITAL_SYSTEM_PROMPT, messages: [{ role: "user", content: `<data>\n${JSON.stringify(facts)}\n</data>` }] }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!res.ok) { console.error("Working capital AI call failed", res.status, (await res.text()).slice(0, 300)); return null; }
    const body = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    const final = parseCapitalReply(text, b);
    if (!final) { console.error("Working capital AI reply was not usable", text.slice(0, 300)); return null; }
    return { final, model };
  } catch (e) {
    console.error("Working capital AI call error", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The approach this workspace has chosen (Moderate until someone picks one). */
export async function loadApproach(supabase: SupabaseClient, workspaceId: string): Promise<Approach> {
  const r = await supabase.from("working_capital_settings").select("approach").eq("workspace_id", workspaceId).maybeSingle();
  return asApproach((r.data as { approach?: string } | null)?.approach);
}

/** Works out a new estimate, saves it as a new row and returns it. Never throws: a failure to save still returns the estimate. */
export async function refreshWorkingCapital(supabase: SupabaseClient, ws: Ws, today: string, reason: Reason): Promise<StoredEstimate | null> {
  try {
    const input = await loadCapitalInput(supabase, ws, today);
    const approach = await loadApproach(supabase, ws.id);
    const b = baselineEstimate(input, approach);
    if (!b.ok) return null;
    const facts = buildCapitalFacts(input, b);
    const ai = await askModel(facts, b);
    const final = ai?.final ?? formulaFinal(input, b, (n) => fmtMoney(n, ws.currency));
    const scale = b.baseline > 0 ? final.recommended / b.baseline : 1;
    const row = {
      workspace_id: ws.id, reason, approach, source: final.source, model: ai?.model ?? null, currency: ws.currency,
      recommended: final.recommended, low: final.low, high: final.high, baseline: b.baseline, per_new_sku: Math.round(b.perNewSku * scale * 100) / 100,
      skus: b.skus, inputs: facts as object, narrative: final.narrative,
    };
    const saved = await supabase.from("working_capital_estimates").insert(row).select(ESTIMATE_COLUMNS).single();
    if (saved.error) { console.error("Working capital estimate could not be saved", saved.error.message); }
    const got = saved.data as unknown as StoredEstimate | null;
    return got ? normalise(got) : { id: "", created_at: new Date().toISOString(), reason, approach, source: final.source, model: ai?.model ?? null, currency: ws.currency, recommended: row.recommended, low: row.low, high: row.high, baseline: row.baseline, per_new_sku: row.per_new_sku, skus: row.skus, narrative: final.narrative };
  } catch (e) {
    console.error("Working capital refresh failed", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Postgres returns numeric columns as strings; the screen wants numbers. */
export function normalise(r: StoredEstimate): StoredEstimate {
  return { ...r, recommended: num(r.recommended), low: num(r.low), high: num(r.high), baseline: num(r.baseline), per_new_sku: num(r.per_new_sku), skus: num(r.skus) };
}
