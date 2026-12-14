"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/format";
import { failFields, failTo, friendlyDbError } from "@/lib/forms";

type Result = { event_id: string; cartons_on_hand: number; needs_reorder: boolean };
const back = (params: Record<string, string>): never => redirect(`/inventory?${new URLSearchParams(params).toString()}`);

export async function breakCarton(formData: FormData) {
  const productId = String(formData.get("product_id") ?? "");
  if (!UUID_RE.test(productId)) back({ error: "Unknown product." });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("break_carton", { p_product_id: productId });
  if (error) back({ error: error.message });
  const r = data as Result;
  revalidatePath("/inventory");
  back({
    note: `Carton broken. ${r.cartons_on_hand} left${r.needs_reorder ? ". Time to reorder!" : "."}`,
    undo: r.event_id,
  });
}

export async function undoBreak(formData: FormData) {
  const eventId = String(formData.get("event_id") ?? "");
  if (!UUID_RE.test(eventId)) back({ error: "Unknown carton break." });
  const supabase = await createClient();
  const { error } = await supabase.rpc("undo_carton_break", { p_event_id: eventId });
  if (error) back({ error: error.message });
  revalidatePath("/inventory");
  back({ note: "Carton break undone." });
}

export type QuickResult = { ok: true; eventId: string; cartons: number; needsReorder: boolean } | { ok: false; error: string };

/** Same as breakCarton but answers instead of redirecting, so the slide-to-cut dialog can show its result. */
export async function breakCartonQuick(productId: string): Promise<QuickResult> {
  if (!UUID_RE.test(productId)) return { ok: false, error: "Unknown product." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("break_carton", { p_product_id: productId });
  if (error) return { ok: false, error: error.message };
  const r = data as Result;
  revalidatePath("/inventory");
  revalidatePath("/home");
  return { ok: true, eventId: r.event_id, cartons: r.cartons_on_hand, needsReorder: r.needs_reorder };
}

export async function undoBreakQuick(eventId: string): Promise<{ ok: boolean; error?: string }> {
  if (!UUID_RE.test(eventId)) return { ok: false, error: "Unknown carton break." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("undo_carton_break", { p_event_id: eventId });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/inventory");
  revalidatePath("/home");
  return { ok: true };
}

/** Sets the number of cartons on hand for one product (decision 134): opening stock or a recount. Saves in place from the Inventory list. */
export async function setCartonsOnHand(formData: FormData): Promise<void> {
  const here = "/inventory";
  const productId = String(formData.get("product_id") ?? "");
  const raw = String(formData.get("cartons") ?? "").trim();
  if (!UUID_RE.test(productId)) return failTo(here, "That product could not be found.");
  if (!/^\d{1,4}$/.test(raw)) return failFields(here, { cartons: "Enter a whole number of cartons from 0 to 9999." });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_cartons_on_hand", { p_product_id: productId, p_cartons: Number(raw) });
  if (error) return failTo(here, friendlyDbError(error, "This product"));
  const r = data as { changed: boolean; previous: number; cartons_on_hand: number };
  revalidatePath("/inventory");
  revalidatePath("/home");
  return failTo(here, r.changed ? `Cartons on hand set to ${r.cartons_on_hand} (was ${r.previous}).` : "That is already the count. Nothing changed.", "ok");
}
