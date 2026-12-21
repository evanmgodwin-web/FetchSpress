"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { checkLineRows, type LineEdit, type NewLine } from "@/lib/orderLineEdit";
import { requireWorkspace } from "@/lib/workspace";

export type SaveLinesResult = { ok: true; warnings?: string[] } | { ok: false; error?: string; fields?: Record<string, string> };

const LOCKED = "Order lines are locked because the order has an active payment. Void the payment first if a line must change.";

/**
 * Saves every change to an order's lines in one go (decision 116): edited quantities and costs, removed lines and new products.
 * Everything is checked first and every problem is returned together, keyed by field. Then new lines are added, edited lines
 * updated and removed lines deleted, in that order so an order never sits without a line.
 */
export async function saveOrderLines(input: { orderId: string; edits: LineEdit[]; removes: string[]; adds: NewLine[] }): Promise<SaveLinesResult> {
  const orderId = String(input?.orderId ?? "");
  if (!UUID_RE.test(orderId)) return { ok: false, error: "That order could not be found." };
  const edits = (Array.isArray(input.edits) ? input.edits : []).map((e) => ({ id: String(e.id), qty: String(e.qty ?? ""), cost: String(e.cost ?? ""), update: e.update === true }));
  const adds = (Array.isArray(input.adds) ? input.adds : []).map((a) => ({ key: String(a.key), productId: String(a.productId ?? ""), qty: String(a.qty ?? ""), cost: String(a.cost ?? ""), update: a.update === true }));
  const removes = (Array.isArray(input.removes) ? input.removes : []).map(String);
  if (edits.length + adds.length + removes.length > 600 || [...edits.map((e) => e.id), ...removes].some((id) => !UUID_RE.test(id))) return { ok: false, error: "Nothing to save." };
  if (edits.length + adds.length + removes.length === 0) return { ok: true };

  const fields = checkLineRows(edits, adds);
  const { supabase, workspace } = await requireWorkspace();
  const { data: order } = await supabase.from("orders").select("supplier_id").eq("id", orderId).maybeSingle();
  if (!order) return { ok: false, error: "That order could not be found." };
  const supplierId = (order as { supplier_id: string }).supplier_id;
  const { data: current } = await supabase.from("order_lines").select("id, product_id").eq("order_id", orderId);
  const existing = (current ?? []) as { id: string; product_id: string }[];
  const onOrder = new Set(existing.map((l) => l.product_id));

  // New rows: not already on the order; a blank cost needs a current supplier price.
  const priced = new Map<string, number>();
  const addIds = adds.map((a) => a.productId).filter((id) => UUID_RE.test(id));
  if (addIds.length) {
    const { data } = await supabase.from("supplier_products").select("product_id, current_unit_cost").eq("workspace_id", workspace.id).eq("supplier_id", supplierId).is("archived_at", null).in("product_id", addIds);
    for (const p of (data ?? []) as { product_id: string; current_unit_cost: number | string }[]) priced.set(p.product_id, Number(p.current_unit_cost));
  }
  for (const a of adds) {
    if (fields[`product:${a.key}`] || !UUID_RE.test(a.productId)) continue;
    if (onOrder.has(a.productId)) fields[`product:${a.key}`] = "That product is already on this order.";
    else if (a.cost.trim() === "" && !fields[`cost:${a.key}`] && !priced.has(a.productId)) fields[`cost:${a.key}`] = "This supplier has no current price for that product. Enter a unit cost.";
  }
  if (Object.keys(fields).length) return { ok: false, fields };
  if (existing.length - removes.length + adds.length < 1) return { ok: false, error: "An order must keep at least one line." };

  const fail = (e: { code?: string; message: string }): SaveLinesResult =>
    ({ ok: false, error: e.message.includes("locked") ? LOCKED : e.code === "23505" ? "One of those products is already on this order. Refresh the page and try again." : friendlyDbError(e, "These lines") });
  if (adds.length) {
    const rows = adds.map((a) => ({ workspace_id: workspace.id, order_id: orderId, product_id: a.productId, quantity: Number(a.qty), unit_cost: a.cost.trim() === "" ? priced.get(a.productId)! : Number(a.cost) }));
    const { error } = await supabase.from("order_lines").insert(rows);
    if (error) return fail(error);
  }
  for (const e of edits) {
    const { error } = await supabase.from("order_lines").update({ quantity: Number(e.qty), unit_cost: Number(e.cost) }).eq("id", e.id).eq("order_id", orderId);
    if (error) return fail(error);
  }
  if (removes.length) {
    const { error } = await supabase.from("order_lines").delete().in("id", removes).eq("order_id", orderId);
    if (error) return fail(error);
  }
  // Optional: keep the cost typed on a new row as this supplier's catalogue price (links the product if it was not linked).
  const warnings: string[] = [];
  // Same for existing lines whose cost was changed and the person chose to update the catalogue too.
  const keep: { productId: string; cost: string; update: boolean }[] = adds.map((a) => ({ productId: a.productId, cost: a.cost, update: a.update }));
  const asked = edits.filter((e) => e.update);
  if (asked.length) {
    const found = await supabase.from("order_lines").select("id, product_id").eq("order_id", orderId).in("id", asked.map((e) => e.id));
    const pid = new Map(((found.data ?? []) as { id: string; product_id: string }[]).map((r) => [r.id, r.product_id]));
    for (const e of asked) if (pid.has(e.id)) keep.push({ productId: pid.get(e.id)!, cost: e.cost, update: true });
  }
  for (const a of keep) {
    if (!a.update || a.cost.trim() === "") continue;
    const found = await supabase.from("supplier_products").select("id").eq("workspace_id", workspace.id).eq("supplier_id", supplierId).eq("product_id", a.productId).maybeSingle();
    const row = found.data as { id: string } | null;
    const res = row
      ? await supabase.from("supplier_products").update({ current_unit_cost: Number(a.cost), archived_at: null }).eq("id", row.id)
      : await supabase.from("supplier_products").insert({ workspace_id: workspace.id, supplier_id: supplierId, product_id: a.productId, current_unit_cost: Number(a.cost) });
    if (res.error) warnings.push("One supplier price could not be updated. The order lines were saved.");
  }
  if (warnings.length) revalidatePath("/catalogue", "layout");
  revalidatePath(`/orders/${orderId}`); revalidatePath("/orders"); revalidatePath("/finances"); revalidatePath("/home");
  return { ok: true, warnings: [...new Set(warnings)] };
}
