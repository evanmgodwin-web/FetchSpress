"use server";

import { todayIn } from "@/lib/forecast";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { stillOwed } from "@/lib/totals";
import { UUID_RE, isStatus , fmtDate } from "@/lib/format";
import { Check, failFields, failTo, friendlyDbError, parseMoney, text, textOrNull } from "@/lib/forms";
import { importance } from "@/lib/noteFlag";
import { requireWorkspace } from "@/lib/workspace";
import { parseIso } from "@/lib/calendar";
import { queueCapitalRefresh } from "@/lib/capitalHook";

function orderId(formData: FormData): string {
  const id = String(formData.get("order_id") ?? "");
  if (!UUID_RE.test(id)) redirect("/orders");
  return id;
}
const startsProduction = (status: string): boolean => status === "in_production" || status === "shipped" || status === "delivered";
const notYetOrdered = (orderDate: string): string => `This order is dated ${fmtDate(orderDate)}. Change the order date to today or earlier first.`;
const fail = (id: string, message: string, page = ""): never => redirect(`/orders/${id}${page}?error=${encodeURIComponent(message)}`);

/** Saves a new status straight from the status menu (decision 85); the screen shows a toast and refreshes. */
export async function changeOrderStatus(id: string, status: string, startOver?: boolean): Promise<{ ok: true } | { ok: false; error: string; askStartOver?: boolean }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That order could not be found." };
  if (!isStatus(String(status))) return { ok: false, error: "Choose a valid status." };
  const { supabase, workspace } = await requireWorkspace();
  const change = { status };
  const now = await supabase.from("orders").select("status, order_date").eq("id", id).maybeSingle();
  const was = now.data as { status: string; order_date: string } | null;
  // Production cannot start before the order does (decision 320).
  if (was && startsProduction(status) && was.order_date > todayIn(workspace.timezone)) return { ok: false, error: notYetOrdered(was.order_date) };
  // Pending is a draft: going back to it clears the production dates, so it is confirmed first (decision 306).
  if (status === "pending" && !startOver && was && was.status !== "pending") return { ok: false, error: "Moving to Pending starts this order over.", askStartOver: true };
  const { error } = await supabase.from("orders").update(change).eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This order") };
  revalidatePath(`/orders/${id}`);
  revalidatePath("/orders");
  revalidatePath("/finances");
  queueCapitalRefresh(supabase, workspace, "order_status");
  return { ok: true };
}

/** Saves a tracking link from the Orders list menu, and marks the order shipped when asked (decision 294). */
export async function saveOrderTracking(id: string, url: string, markShipped: boolean, readyOn = ""): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That order could not be found." };
  const link = String(url ?? "").trim();
  if (!/^https?:\/\/\S+$/i.test(link)) return { ok: false, error: "Enter a full web link starting with http:// or https://." };
  const { supabase, workspace } = await requireWorkspace();
  const order = await supabase.from("orders").select("status, order_date, started_set_on, production_done_on").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  if (order.error || !order.data) return { ok: false, error: "That order could not be found." };
  const status = order.data.status as string;
  if (status === "canceled") return { ok: false, error: "Tracking cannot be added to a canceled order." };
  const ship = markShipped && (status === "pending" || status === "in_production");
  const change: { tracking_url: string; status?: string; ready_set_on?: string } = { tracking_url: link };
  if (ship && (order.data.order_date as string) > todayIn(workspace.timezone)) return { ok: false, error: notYetOrdered(order.data.order_date as string) };
  if (ship) {
    change.status = "shipped";
    // The ready to ship date asked for with "mark shipped" (decision 296); the same date as already worked out is not pinned.
    const earliest = (order.data.started_set_on ?? order.data.order_date) as string;
    if (!parseIso(readyOn)) return { ok: false, error: "Choose the ready to ship date." };
    if (readyOn > todayIn(workspace.timezone)) return { ok: false, error: "The ready to ship date cannot be in the future." };
    if (readyOn !== order.data.production_done_on) {
      if (readyOn < earliest) return { ok: false, error: "The ready to ship date cannot be before the order date or the production start you entered." };
      change.ready_set_on = readyOn;
    }
  }
  const { error } = await supabase.from("orders").update(change).eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This order") };
  revalidateOrder(id);
  if (ship) queueCapitalRefresh(supabase, workspace, "order_status");
  return { ok: true };
}

/** Takes the tracking link off an order (decision 294). The status is left as it is. */
export async function removeOrderTracking(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That order could not be found." };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("orders").update({ tracking_url: null }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This order") };
  revalidateOrder(id);
  return { ok: true };
}

/** Deletes an order (decision 294): the database hides it, with its payments and files, everywhere. */
export async function deleteOrder(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That order could not be found." };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc("delete_order", { p_order_id: id });
  if (error) return { ok: false, error: error.code === "PGRST202" ? "Deleting orders needs the latest database update first." : friendlyDbError(error, "This order") };
  revalidateOrder(id);
  queueCapitalRefresh(supabase, workspace, "order_status");
  return { ok: true };
}

export async function setTracking(formData: FormData) {
  const id = orderId(formData);
  const raw = String(formData.get("tracking_url") ?? "").trim();
  if (raw && !/^https?:\/\/\S+$/i.test(raw)) fail(id, "Enter a full web link starting with http:// or https://.");
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ tracking_url: raw || null }).eq("id", id);
  if (error) fail(id, error.message);
  revalidatePath(`/orders/${id}`);
  revalidatePath("/orders");
  redirect(`/orders/${id}`);
}

export async function receiveInventory(formData: FormData) {
  const id = orderId(formData);
  const lines: { product_id: string; cartons: number }[] = [];
  const bad: Record<string, string> = {}; // every row with a problem is reported together (decision 107)
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty_")) continue;
    const productId = key.slice(4);
    const text = String(value).trim();
    if (!UUID_RE.test(productId) || text === "") continue;
    if (!/^\d{1,4}$/.test(text)) { bad[key] = "Use a whole number from 0 to 9999."; continue; }
    const cartons = Number(text);
    if (cartons > 0) lines.push({ product_id: productId, cartons });
  }
  if (Object.keys(bad).length) failFields(`/orders/${id}/receive`, bad);
  if (lines.length === 0) fail(id, "Enter the cartons received for at least one product.", "/receive");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receive_inventory", { p_order_id: id, p_lines: lines });
  if (error) fail(id, error.message, "/receive");
  revalidatePath("/inventory", "layout");
  revalidatePath(`/orders/${id}`);
  redirect(`/inventory/receipts/${String(data)}`);
}

export type DraftLineIn = { product_id: string; quantity: string; unit_cost: string; update_catalogue: boolean };
export type DraftOrderIn = {
  supplier_id: string; order_date: string; production_days: string; status: string; invoice: string; idempotency_key: string; lines: DraftLineIn[];
};
export type DraftOrderResult = { ok: true; orderId: string; warnings: string[] } | { ok: false; error: string };

/**
 * Saves a new order from the new-order screen (decision 83): the order and its lines in one step, then, only for
 * lines where the person opted in, the supplier's catalogue price. A failed order leaves catalogue prices untouched.
 */
export async function createOrderDraft(input: DraftOrderIn): Promise<DraftOrderResult> {
  if (!input || !Array.isArray(input.lines)) return { ok: false, error: "Nothing to save." };
  if (!UUID_RE.test(String(input.supplier_id))) return { ok: false, error: "Choose a supplier." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.order_date))) return { ok: false, error: "Order date is required." };
  const days = String(input.production_days).trim();
  if (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 365) return { ok: false, error: "Production days: enter whole business days from 1 to 365." };
  if (!isStatus(String(input.status))) return { ok: false, error: "Choose a status." };
  if (input.lines.length === 0) return { ok: false, error: "Add at least one product." };
  if (input.lines.length > 500) return { ok: false, error: "An order can have at most 500 lines." };

  const lines: { product_id: string; quantity: number; unit_cost: number }[] = [];
  const updates: { product_id: string; unit_cost: number }[] = [];
  const seen = new Set<string>();
  for (const l of input.lines) {
    if (!UUID_RE.test(String(l.product_id))) return { ok: false, error: "A product on this order could not be found." };
    if (seen.has(l.product_id)) return { ok: false, error: "A product can appear only once per order." };
    seen.add(l.product_id);
    const qty = String(l.quantity).trim();
    if (!/^[1-9]\d{0,6}$/.test(qty)) return { ok: false, error: "Every quantity must be a whole number of 1 or more." };
    const cost = parseMoney(String(l.unit_cost), 4, "Unit cost");
    if (cost.error) return { ok: false, error: cost.error };
    if (cost.value === null) return { ok: false, error: "Enter a unit cost for every product on the order." };
    lines.push({ product_id: l.product_id, quantity: Number(qty), unit_cost: cost.value });
    if (l.update_catalogue === true) updates.push({ product_id: l.product_id, unit_cost: cost.value });
  }

  const { supabase, workspace } = await requireWorkspace();
  if (startsProduction(input.status) && input.order_date > todayIn(workspace.timezone)) return { ok: false, error: "An order dated in the future can only be saved as Pending." };
  const { data, error } = await supabase.rpc("create_order", {
    p_supplier_id: input.supplier_id, p_order_date: input.order_date, p_production_days: Number(days), p_lines: lines, p_freight: [],
    p_supplier_invoice_number: String(input.invoice ?? "").trim() || null, p_idempotency_key: String(input.idempotency_key ?? "").trim() || null,
    p_status: input.status,
  });
  if (error) return { ok: false, error: friendlyDbError(error, "This order") };
  const orderId = String(data);

  const warnings: string[] = [];
  for (const u of updates) {
    const existing = await supabase.from("supplier_products").select("id, archived_at").eq("workspace_id", workspace.id).eq("supplier_id", input.supplier_id).eq("product_id", u.product_id).maybeSingle();
    const row = existing.data as { id: string; archived_at: string | null } | null;
    const res = row
      ? await supabase.from("supplier_products").update({ current_unit_cost: u.unit_cost, archived_at: null }).eq("id", row.id)
      : await supabase.from("supplier_products").insert({ workspace_id: workspace.id, supplier_id: input.supplier_id, product_id: u.product_id, current_unit_cost: u.unit_cost });
    if (res.error) warnings.push("One supplier price could not be updated. The order itself was saved.");
  }
  revalidatePath("/orders");
  revalidatePath("/catalogue", "layout");
  revalidatePath("/finances");
  queueCapitalRefresh(supabase, workspace, "order_created");
  return { ok: true, orderId, warnings: [...new Set(warnings)] };
}

export async function recordPayment(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const type = text(formData, "type");
  const c = new Check();
  if (type !== "deposit" && type !== "balance" && type !== "shipping") c.add("type", "Choose a payment type.");
  const amount = parseMoney(text(formData, "amount"), 2, "Amount");
  c.addIf("amount", amount.error);
  if (!amount.error && (amount.value === null || amount.value <= 0)) c.add("amount", "Enter the payment amount.");
  const date = text(formData, "payment_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) c.add("payment_date", "Enter the payment date.");
  const method = text(formData, "freight_method");
  if (type === "shipping" && method !== "express" && method !== "ocean_freight") c.add("freight_method", "A shipping payment needs Express or Ocean freight.");
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  const { data: order } = await supabase.from("orders").select("order_date, status, started_set_on, ready_set_on, delivered_on").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  if (!order) return failTo(here, "That order could not be found.");
  if (date > todayIn(workspace.timezone)) return failFields(here, { payment_date: "The payment date cannot be in the future." });
  if (date < (order.order_date as string)) return failFields(here, { payment_date: `The payment date cannot be before the order date, ${fmtDate(order.order_date as string)}.` });
  // Each kind of payment counts against its own side, and cannot pay more than is still owed there (decision 317).
  const [linesRes, freightRes, paidRes] = await Promise.all([
    supabase.from("order_lines").select("quantity, unit_cost").eq("workspace_id", workspace.id).eq("order_id", id),
    supabase.from("order_freight_charges").select("amount").eq("workspace_id", workspace.id).eq("order_id", id),
    supabase.from("payments").select("type, amount, voided_at, idempotency_key").eq("workspace_id", workspace.id).eq("order_id", id),
  ]);
  if (linesRes.error || freightRes.error || paidRes.error) return failTo(here, "The payment could not be checked. Please try again.");
  const key = textOrNull(formData, "idempotency_key");
  if (key && paidRes.data.some((p) => p.idempotency_key === key)) return failTo(here, "That payment was already recorded.");
  if (type === "shipping" && freightRes.data.length === 0) return failFields(here, { type: "Add a freight charge first." });
  const owed = stillOwed(linesRes.data, freightRes.data, paidRes.data);
  const left = type === "shipping" ? owed.freight : owed.product;
  const side = type === "shipping" ? "freight" : "products";
  if ((amount.value as number) > left) return failFields(here, { amount: left > 0 ? `Only ${left.toFixed(2)} is still owed on ${side}.` : `Nothing is still owed on ${side}.` });
  // A shipping payment does not make an order ready by itself: the person says so, with the date (decision 319).
  const readyOn = type === "shipping" && !order.ready_set_on && order.status !== "pending" && order.status !== "canceled" ? text(formData, "ready_on") : "";
  if (type === "shipping" && order.status === "in_production" && !order.ready_set_on) {
    const answer = text(formData, "ready_answer");
    if (answer !== "yes" && answer !== "no") return failFields(here, { ready_answer: "Say whether the order is ready to ship." });
    if (answer === "yes" && !readyOn) return failFields(here, { ready_on: "Choose the ready to ship date." });
  }
  if (readyOn) {
    if (!parseIso(readyOn) || readyOn > todayIn(workspace.timezone)) return failFields(here, { ready_on: "The ready to ship date cannot be in the future." });
    if (readyOn < (order.order_date as string)) return failFields(here, { ready_on: `The ready to ship date cannot be before the order date, ${fmtDate(order.order_date as string)}.` });
    if (order.started_set_on && readyOn < (order.started_set_on as string)) return failFields(here, { ready_on: `The ready to ship date cannot be before the production start you entered, ${fmtDate(order.started_set_on as string)}.` });
    if (order.delivered_on && readyOn > (order.delivered_on as string)) return failFields(here, { ready_on: "The ready to ship date cannot be after the delivery date." });
  }
  const { error } = await supabase.from("payments").insert({
    workspace_id: workspace.id, order_id: id, type, amount: amount.value, payment_date: date,
    confirmation_number: textOrNull(formData, "confirmation_number"), freight_method: type === "shipping" ? method : null,
    idempotency_key: textOrNull(formData, "idempotency_key"),
  });
  if (error) return failTo(here, error.code === "23505" ? "That payment was already recorded." : friendlyDbError(error, "This payment"));
  if (readyOn) {
    const marked = await supabase.from("orders").update({ ready_set_on: readyOn }).eq("workspace_id", workspace.id).eq("id", id);
    if (marked.error) return failTo(here, "The payment was recorded, but the ready to ship date was not saved. Add it under Details.");
  }
  revalidatePath(here);
  revalidatePath("/orders");
  revalidatePath("/finances");
  queueCapitalRefresh(supabase, workspace, "payment");
  return redirect(here);
}

/** Payments are never deleted or edited: a mistaken one is voided with a reason, then entered again. */
export async function voidPayment(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const paymentId = text(formData, "payment_id");
  const reason = text(formData, "reason");
  if (!UUID_RE.test(paymentId)) return redirect(here);
  if (!reason) return failFields(here, { reason: "Give a reason for voiding the payment." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("payments").update({ void_reason: reason }).eq("id", paymentId).eq("order_id", id);
  if (error) return failTo(here, friendlyDbError(error, "This payment"));
  revalidatePath(here);
  revalidatePath("/orders");
  revalidatePath("/finances");
  queueCapitalRefresh(supabase, workspace, "payment");
  return redirect(here);
}

export async function addFreight(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const amount = parseMoney(text(formData, "amount"), 2, "Freight amount");
  const c = new Check();
  c.addIf("amount", amount.error);
  if (!amount.error && amount.value === null) c.add("amount", "Enter the freight amount (0 is allowed).");
  const method = text(formData, "freight_method");
  if (method !== "" && method !== "express" && method !== "ocean_freight") c.add("freight_method", "Choose Express or Ocean freight.");
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("order_freight_charges").insert({ workspace_id: workspace.id, order_id: id, method: method || null, amount: amount.value });
  if (error) return failTo(here, friendlyDbError(error, "This freight charge"));
  revalidatePath(here);
  revalidatePath("/orders");
  return redirect(here);
}

export async function setProductionDays(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const raw = text(formData, "production_days");
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 365) return failFields(here, { production_days: "Production days must be a whole number from 1 to 365." });
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ production_days: Number(raw) }).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "Production days"));
  revalidatePath(here);
  revalidatePath("/orders");
  revalidatePath("/finances");
  revalidatePath("/home");
  return redirect(here);
}


/** A freight charge cannot be removed or lowered below what has already been paid on freight (decision 318). */
async function underPaidFreight(supabase: Awaited<ReturnType<typeof createClient>>, orderIdValue: string, chargeId: string, next: number): Promise<string | null> {
  const [charges, paid] = await Promise.all([
    supabase.from("order_freight_charges").select("id, amount").eq("order_id", orderIdValue),
    supabase.from("payments").select("amount").eq("order_id", orderIdValue).eq("type", "shipping").is("voided_at", null),
  ]);
  if (charges.error || paid.error) return "The freight payments could not be checked. Please try again.";
  const sum = (a: { amount: number | string }[]) => a.reduce((n, x) => n + Math.round(Number(x.amount) * 100), 0);
  const before = sum(charges.data);
  const after = sum(charges.data.filter((c) => c.id !== chargeId)) + Math.round(next * 100);
  const spent = sum(paid.data);
  if (after >= before || after >= spent) return null;
  return `${(spent / 100).toFixed(2)} has already been paid on freight. Void that payment first.`;
}

export async function saveCharge(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const chargeId = text(formData, "charge_id");
  if (!UUID_RE.test(chargeId)) return redirect(here);
  const amount = parseMoney(text(formData, "amount"), 2, "Freight amount");
  const c = new Check();
  c.addIf("amount", amount.error);
  if (!amount.error && amount.value === null) c.add("amount", "Enter the freight amount (0 is allowed).");
  const method = text(formData, "freight_method");
  if (method !== "" && method !== "express" && method !== "ocean_freight") c.add("freight_method", "Choose Express or Ocean freight.");
  c.failIfAny(here);
  const supabase = await createClient();
  const short = await underPaidFreight(supabase, id, chargeId, amount.value as number);
  if (short) return failFields(here, { amount: short });
  const { error } = await supabase.from("order_freight_charges").update({ amount: amount.value, method: method || null }).eq("id", chargeId).eq("order_id", id);
  if (error) return failTo(here, friendlyDbError(error, "This freight charge"));
  revalidateOrder(id);
  return redirect(here);
}

export async function removeCharge(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const chargeId = text(formData, "charge_id");
  if (!UUID_RE.test(chargeId)) return redirect(here);
  const supabase = await createClient();
  const short = await underPaidFreight(supabase, id, chargeId, 0);
  if (short) return failTo(here, short);
  const { error } = await supabase.from("order_freight_charges").delete().eq("id", chargeId).eq("order_id", id);
  if (error) return failTo(here, friendlyDbError(error, "This freight charge"));
  revalidateOrder(id);
  return redirect(here);
}

/**
 * Changes the order date (decision 126). The estimated ready date, the balance due date and the cycle time all follow from it
 * (the database derives them), so nothing else is edited here. A delivered order's date cannot move past its delivery date.
 */
export async function setOrderDate(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const date = text(formData, "order_date");
  if (!parseIso(date)) return failFields(here, { order_date: "Choose the order date." });
  const { supabase, workspace } = await requireWorkspace();
  const { data: order } = await supabase.from("orders").select("status, cycle_started_on, delivered_on, started_set_on, ready_set_on, production_done_on, arrival_set_on").eq("id", id).maybeSingle();
  if (!order) return failTo(here, "That order could not be found.");
  // A canceled order that had started keeps its start, so the same applies to it.
  if ((startsProduction(order.status as string) || order.cycle_started_on) && date > todayIn(workspace.timezone)) return failFields(here, { order_date: "Production has started, so the order date cannot be in the future." });
  if (order.started_set_on && date > order.started_set_on) return failFields(here, { order_date: `The order date cannot be after the production start you entered, ${fmtDate(order.started_set_on as string)}.` });
  if (order.delivered_on && date > order.delivered_on) return failFields(here, { order_date: "The order date cannot be after the delivery date." });
  if (order.arrival_set_on && date > order.arrival_set_on) return failFields(here, { order_date: `The order date cannot be after the arrival date you entered, ${fmtDate(order.arrival_set_on as string)}.` });
  // Nor after the goods were ready, however that date came about (decision 308).
  const ready = (order.ready_set_on ?? order.production_done_on) as string | null;
  if (ready && date > ready) return failFields(here, { order_date: `The order date cannot be after the ready to ship date, ${fmtDate(ready)}.` });
  // The other side of "no payment before the order date" (decision 304).
  const paid = await supabase.from("payments").select("payment_date").eq("order_id", id).is("voided_at", null).order("payment_date").limit(1);
  const firstPaid = (paid.data?.[0] as { payment_date: string } | undefined)?.payment_date;
  if (firstPaid && date > firstPaid) return failFields(here, { order_date: `The order date cannot be after the first payment, ${fmtDate(firstPaid)}.` });
  const { error } = await supabase.from("orders").update({ order_date: date }).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "The order date"));
  revalidateOrder(id);
  return redirect(here);
}

const DATE_FIELDS = { started: "started_set_on", ready: "ready_set_on", arrival: "arrival_set_on" } as const;

/**
 * Sets or clears a date the user knows better than the system: production started, ready to ship, or estimated arrival
 * (decision 287). An empty value goes back to the worked-out date.
 */
export async function setCycleDate(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const kind = text(formData, "kind") as keyof typeof DATE_FIELDS;
  if (!Object.hasOwn(DATE_FIELDS, kind)) return redirect(here);
  const date = text(formData, "date");
  if (date && !parseIso(date)) return failFields(here, { date: "Choose a date." });
  // Saving the date already shown, without changing it, must not pin it.
  if (date && date === text(formData, "was")) return redirect(here);
  const { supabase, workspace } = await requireWorkspace();
  const { data: order } = await supabase.from("orders").select("status, order_date, started_set_on, production_done_on, delivered_on").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  if (!order) return failTo(here, "That order could not be found.");
  if (order.status === "pending" || order.status === "canceled") return failTo(here, "Move the order into production first.");
  if (date) {
    const today = todayIn(workspace.timezone);
    if (kind !== "arrival" && date > today) return failFields(here, { date: "This date cannot be in the future." });
    if (kind === "started" && date < order.order_date) return failFields(here, { date: `Production cannot start before the order date, ${fmtDate(order.order_date as string)}.` });
    if (kind === "started" && order.production_done_on && date > order.production_done_on) return failFields(here, { date: "Production cannot start after the order was ready to ship." });
    if (kind !== "arrival" && order.delivered_on && date > order.delivered_on) return failFields(here, { date: "This date cannot be after the delivery date." });
    if (kind === "arrival" && order.production_done_on && date < order.production_done_on) return failFields(here, { date: `The order was ready to ship on ${fmtDate(order.production_done_on as string)}, so it cannot arrive before then.` });
    // One floor everywhere (decision 322): the order date, or the production start the user typed.
    if (kind !== "started" && date < order.order_date) return failFields(here, { date: `This date cannot be before the order date, ${fmtDate(order.order_date as string)}.` });
    if (kind !== "started" && order.started_set_on && date < order.started_set_on) return failFields(here, { date: `This date cannot be before the production start you entered, ${fmtDate(order.started_set_on as string)}.` });
  }
  const { error } = await supabase.from("orders").update({ [DATE_FIELDS[kind]]: date || null }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "The date"));
  revalidateOrder(id);
  return redirect(here);
}

/** Corrects the day a delivered order arrived (decision 281). It starts as the day the order was marked Delivered. */
export async function setDeliveredDate(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const date = text(formData, "delivered_on");
  if (!parseIso(date)) return failFields(here, { delivered_on: "Choose the delivery date." });
  const { supabase, workspace } = await requireWorkspace();
  const { data: order } = await supabase.from("orders").select("order_date, status, delivered_on, started_set_on, production_done_on").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  if (!order) return failTo(here, "That order could not be found.");
  if (order.status !== "delivered") return failTo(here, "Mark the order Delivered first.");
  if (date > todayIn(workspace.timezone)) return failFields(here, { delivered_on: "The delivery date cannot be in the future." });
  if (date < order.order_date) return failFields(here, { delivered_on: "The delivery date cannot be before the order date." });
  // A delivery cannot come before the goods were ready, or before production started (decision 299).
  const done = order.production_done_on;
  if (done && date < done) return failFields(here, { delivered_on: `The order was ready to ship on ${fmtDate(done)}. Check the Ready to ship date.` });
  if (order.started_set_on && date < order.started_set_on) return failFields(here, { delivered_on: `The delivery date cannot be before the production start you entered, ${fmtDate(order.started_set_on as string)}.` });
  const { error } = await supabase.from("orders").update({ delivered_on: date }).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "The delivery date"));
  revalidateOrder(id);
  return redirect(here);
}

export async function saveInvoice(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const invoice = text(formData, "invoice");
  if (invoice.length > 80) return failFields(here, { invoice: "The invoice number is too long (80 characters at most)." });
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ supplier_invoice_number: invoice || null }).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "The invoice number"));
  revalidateOrder(id);
  return redirect(here);
}

export async function saveOrderNotes(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const notes = text(formData, "notes");
  if (notes.length > 5000) return failFields(here, { notes: "Notes are too long (5,000 characters at most)." });
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ notes: notes || null, ...importance(formData, notes) }).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "The notes"));
  revalidateOrder(id);
  return redirect(here);
}

function revalidateOrder(id: string): void {
  revalidatePath(`/orders/${id}`);
  revalidatePath("/orders");
  revalidatePath("/finances");
  revalidatePath("/home");
}
