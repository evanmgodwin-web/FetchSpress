"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE, isStatus } from "@/lib/format";
import { failTo, friendlyDbError, parseMoney, text, textOrNull } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

function orderId(formData: FormData): string {
  const id = String(formData.get("order_id") ?? "");
  if (!UUID_RE.test(id)) redirect("/orders");
  return id;
}
const fail = (id: string, message: string, page = ""): never => redirect(`/orders/${id}${page}?error=${encodeURIComponent(message)}`);

export async function setStatus(formData: FormData) {
  const id = orderId(formData);
  const status = String(formData.get("status") ?? "");
  if (!isStatus(status)) fail(id, "Choose a valid status.");
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ status }).eq("id", id);
  if (error) fail(id, error.message);
  revalidatePath(`/orders/${id}`);
  revalidatePath("/orders");
  redirect(`/orders/${id}`);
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
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty_")) continue;
    const productId = key.slice(4);
    const text = String(value).trim();
    if (!UUID_RE.test(productId) || text === "") continue;
    if (!/^\d{1,4}$/.test(text)) fail(id, "Use whole numbers from 0 to 9999 for cartons.", "/receive");
    const cartons = Number(text);
    if (cartons > 0) lines.push({ product_id: productId, cartons });
  }
  if (lines.length === 0) fail(id, "Enter the cartons received for at least one product.", "/receive");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receive_inventory", { p_order_id: id, p_lines: lines });
  if (error) fail(id, error.message, "/receive");
  revalidatePath("/inventory", "layout");
  revalidatePath(`/orders/${id}`);
  redirect(`/inventory/receipts/${String(data)}`);
}

export async function createOrder(formData: FormData): Promise<void> {
  const supplierId = text(formData, "supplier_id");
  if (!UUID_RE.test(supplierId)) return redirect("/orders/new");
  const here = `/orders/new?supplier=${supplierId}`;
  const orderDate = text(formData, "order_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) return failTo(here, "Enter the order date.");
  const days = text(formData, "production_days");
  if (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 365) return failTo(here, "Production days must be a whole number from 1 to 365.");

  const lines: { product_id: string; quantity: number; unit_cost: number }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty_")) continue;
    const productId = key.slice(4);
    const qty = String(value).trim();
    if (!UUID_RE.test(productId) || qty === "") continue;
    if (!/^\d{1,7}$/.test(qty) || Number(qty) < 1) return failTo(here, "Quantities must be whole numbers of 1 or more. Leave a product blank to leave it off the order.");
    const cost = parseMoney(text(formData, `cost_${productId}`), 4, "Unit cost");
    if (cost.error) return failTo(here, cost.error);
    if (cost.value === null) return failTo(here, "Enter a unit cost for every product on the order.");
    lines.push({ product_id: productId, quantity: Number(qty), unit_cost: cost.value });
  }
  if (lines.length === 0) return failTo(here, "Enter a quantity for at least one product.");

  const freight: { method: string | null; amount: number }[] = [];
  const freightAmount = parseMoney(text(formData, "freight_amount"), 2, "Freight");
  if (freightAmount.error) return failTo(here, freightAmount.error);
  if (freightAmount.value !== null) {
    const method = text(formData, "freight_method");
    if (method !== "" && method !== "express" && method !== "ocean_freight") return failTo(here, "Choose Express or Ocean freight.");
    freight.push({ method: method || null, amount: freightAmount.value });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_order", {
    p_supplier_id: supplierId, p_order_date: orderDate, p_production_days: Number(days), p_lines: lines, p_freight: freight,
    p_supplier_invoice_number: textOrNull(formData, "invoice"), p_idempotency_key: textOrNull(formData, "idempotency_key"),
  });
  if (error) return failTo(here, friendlyDbError(error, "This order"));
  revalidatePath("/orders");
  return redirect(`/orders/${String(data)}`);
}

export async function recordPayment(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const type = text(formData, "type");
  if (type !== "deposit" && type !== "balance" && type !== "shipping") return failTo(here, "Choose a payment type.");
  const amount = parseMoney(text(formData, "amount"), 2, "Amount");
  if (amount.error) return failTo(here, amount.error);
  if (amount.value === null || amount.value <= 0) return failTo(here, "Enter the payment amount.");
  const date = text(formData, "payment_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return failTo(here, "Enter the payment date.");
  const method = text(formData, "freight_method");
  if (type === "shipping" && method !== "express" && method !== "ocean_freight") return failTo(here, "A shipping payment needs Express or Ocean freight.");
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
  if (!reason) return failTo(here, "Give a reason for voiding the payment.");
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
  if (amount.error) return failTo(here, amount.error);
  if (amount.value === null) return failTo(here, "Enter the freight amount (0 is allowed).");
  const method = text(formData, "freight_method");
  if (method !== "" && method !== "express" && method !== "ocean_freight") return failTo(here, "Choose Express or Ocean freight.");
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
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 365) return failTo(here, "Production days must be a whole number from 1 to 365.");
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
  if (qty === null) return failTo(here, "Quantity must be a whole number of 1 or more.");
  const cost = parseMoney(text(formData, "unit_cost"), 4, "Unit cost");
  if (cost.error) return failTo(here, cost.error);
  if (cost.value === null) return failTo(here, "Enter the unit cost.");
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
  if (!UUID_RE.test(productId)) return failTo(here, "Choose a product to add.");
  const qty = intIn(text(formData, "quantity"), 1, 9999999);
  if (qty === null) return failTo(here, "Quantity must be a whole number of 1 or more.");
  const cost = parseMoney(text(formData, "unit_cost"), 4, "Unit cost");
  if (cost.error) return failTo(here, cost.error);
  const { supabase, workspace } = await requireWorkspace();
  let unit = cost.value;
  if (unit === null) {
    // Blank cost means "use this supplier's current price for the product".
    const { data: order } = await supabase.from("orders").select("supplier_id").eq("id", id).maybeSingle();
    const { data: price } = order
      ? await supabase.from("supplier_products").select("current_unit_cost").eq("workspace_id", workspace.id).eq("supplier_id", (order as { supplier_id: string }).supplier_id).eq("product_id", productId).is("archived_at", null).maybeSingle()
      : { data: null };
    if (!price) return failTo(here, "This supplier has no current price for that product. Enter a unit cost.");
    unit = Number((price as { current_unit_cost: number | string }).current_unit_cost);
  }
  const { error } = await supabase.from("order_lines").insert({ workspace_id: workspace.id, order_id: id, product_id: productId, quantity: qty, unit_cost: unit });
  if (error) return failTo(here, error.code === "23505" ? "That product is already on this order. Edit its line instead." : lineError(error));
  revalidateOrder(id);
  return redirect(here);
}

export async function saveCharge(formData: FormData): Promise<void> {
  const id = orderId(formData);
  const here = `/orders/${id}`;
  const chargeId = text(formData, "charge_id");
  if (!UUID_RE.test(chargeId)) return redirect(here);
  const amount = parseMoney(text(formData, "amount"), 2, "Freight amount");
  if (amount.error) return failTo(here, amount.error);
  if (amount.value === null) return failTo(here, "Enter the freight amount (0 is allowed).");
  const method = text(formData, "freight_method");
  if (method !== "" && method !== "express" && method !== "ocean_freight") return failTo(here, "Choose Express or Ocean freight.");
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
  if (invoice.length > 80) return failTo(here, "The invoice number is too long (80 characters at most).");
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
