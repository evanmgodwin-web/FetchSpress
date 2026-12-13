"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE, isStatus } from "@/lib/format";
import { Check, failFields, failTo, friendlyDbError, parseMoney, text, textOrNull } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

function orderId(formData: FormData): string {
  const id = String(formData.get("order_id") ?? "");
  if (!UUID_RE.test(id)) redirect("/orders");
  return id;
}
const fail = (id: string, message: string, page = ""): never => redirect(`/orders/${id}${page}?error=${encodeURIComponent(message)}`);

/** Saves a new status straight from the status menu (decision 85); the screen shows a toast and refreshes. */
export async function changeOrderStatus(id: string, status: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That order could not be found." };
  if (!isStatus(String(status))) return { ok: false, error: "Choose a valid status." };
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ status }).eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This order") };
  revalidatePath(`/orders/${id}`);
  revalidatePath("/orders");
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
  const { error } = await supabase.from("payments").insert({
    workspace_id: workspace.id, order_id: id, type, amount: amount.value, payment_date: date,
    confirmation_number: textOrNull(formData, "confirmation_number"), freight_method: type === "shipping" ? method : null,
    idempotency_key: textOrNull(formData, "idempotency_key"),
  });
  if (error) return failTo(here, error.code === "23505" ? "That payment was already recorded." : friendlyDbError(error, "This payment"));
  revalidatePath(here);
  revalidatePath("/orders");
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
  const supabase = await createClient();
  const { error } = await supabase.from("payments").update({ void_reason: reason }).eq("id", paymentId).eq("order_id", id);
  if (error) return failTo(here, friendlyDbError(error, "This payment"));
  revalidatePath(here);
  revalidatePath("/orders");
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

const intIn = (raw: string, min: number, max: number): number | null => (/^\d{1,7}$/.test(raw) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : null);
const LOCKED = "Order lines are locked because the order has an active payment. Void the payment first if a line must change.";
const lineError = (e: { code?: string; message: string }): string =>
  e.message.includes("locked") ? LOCKED : e.message.includes("at least one line") ? "An order must keep at least one line." : friendlyDbError(e, "This line");

export async function saveLine(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const lineId = text(formData, "line_id");
  if (!UUID_RE.test(lineId)) return redirect(here);
  const qty = intIn(text(formData, "quantity"), 1, 9999999);
  const cost = parseMoney(text(formData, "unit_cost"), 4, "Unit cost");
  const c = new Check();
  if (qty === null) c.add("quantity", "Quantity must be a whole number of 1 or more.");
  c.addIf("unit_cost", cost.error);
  if (!cost.error && cost.value === null) c.add("unit_cost", "Enter the unit cost.");
  c.failIfAny(here);
  const supabase = await createClient();
  const { error } = await supabase.from("order_lines").update({ quantity: qty, unit_cost: cost.value }).eq("id", lineId).eq("order_id", id);
  if (error) return failTo(here, lineError(error));
  revalidateOrder(id);
  return redirect(here);
}

export async function removeLine(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const lineId = text(formData, "line_id");
  if (!UUID_RE.test(lineId)) return redirect(here);
  const supabase = await createClient();
  const { error } = await supabase.from("order_lines").delete().eq("id", lineId).eq("order_id", id);
  if (error) return failTo(here, lineError(error));
  revalidateOrder(id);
  return redirect(here);
}

export async function addLine(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const productId = text(formData, "product_id");
  const qty = intIn(text(formData, "quantity"), 1, 9999999);
  const cost = parseMoney(text(formData, "unit_cost"), 4, "Unit cost");
  const c = new Check();
  if (!UUID_RE.test(productId)) c.add("product_id", "Choose a product to add.");
  if (qty === null) c.add("quantity", "Quantity must be a whole number of 1 or more.");
  c.addIf("unit_cost", cost.error);
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  let unit = cost.value;
  if (unit === null) {
    // Blank cost means "use this supplier's current price for the product".
    const { data: order } = await supabase.from("orders").select("supplier_id").eq("id", id).maybeSingle();
    const { data: price } = order
      ? await supabase.from("supplier_products").select("current_unit_cost").eq("workspace_id", workspace.id).eq("supplier_id", (order as { supplier_id: string }).supplier_id).eq("product_id", productId).is("archived_at", null).maybeSingle()
      : { data: null };
    if (!price) return failFields(here, { unit_cost: "This supplier has no current price for that product. Enter a unit cost." });
    unit = Number((price as { current_unit_cost: number | string }).current_unit_cost);
  }
  const { error } = await supabase.from("order_lines").insert({ workspace_id: workspace.id, order_id: id, product_id: productId, quantity: qty, unit_cost: unit });
  if (error) return error.code === "23505" ? failFields(here, { product_id: "That product is already on this order. Edit its line instead." }) : failTo(here, lineError(error));
  revalidateOrder(id);
  return redirect(here);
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
  const { error } = await supabase.from("order_freight_charges").delete().eq("id", chargeId).eq("order_id", id);
  if (error) return failTo(here, friendlyDbError(error, "This freight charge"));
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

function revalidateOrder(id: string): void {
  revalidatePath(`/orders/${id}`);
  revalidatePath("/orders");
  revalidatePath("/finances");
  revalidatePath("/home");
}
