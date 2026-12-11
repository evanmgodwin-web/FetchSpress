"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE, isStatus } from "@/lib/format";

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
