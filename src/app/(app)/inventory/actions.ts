"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/format";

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
