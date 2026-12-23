"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { todayIn } from "@/lib/forecast";
import { SNOOZE_CHOICES } from "@/lib/snooze";
import { requireWorkspace } from "@/lib/workspace";

export type SnoozeResult = { ok: true } | { ok: false; error: string };

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Snoozes a low product on Reorder soon for the whole team (decision 248). Snoozing again replaces the earlier snooze. */
export async function snoozeReorder(productId: string, days: number, cartonsOnHand: number): Promise<SnoozeResult> {
  if (!UUID_RE.test(String(productId)) || !SNOOZE_CHOICES.some((c) => c.days === days)) return { ok: false, error: "That snooze could not be set." };
  const { supabase, user, workspace } = await requireWorkspace();
  const meta = (user.user_metadata ?? {}) as { full_name?: string; name?: string };
  const name = (meta.full_name || meta.name || user.email?.split("@")[0] || "Someone").slice(0, 120);
  const { error } = await supabase.from("reorder_snoozes").upsert({
    workspace_id: workspace.id, product_id: productId, snoozed_until: addDays(todayIn(workspace.timezone), days),
    stock_at_snooze: Number.isFinite(cartonsOnHand) ? Math.max(0, cartonsOnHand) : 0, snoozed_by: user.id, snoozed_by_name: name, snoozed_at: new Date().toISOString(),
  }, { onConflict: "workspace_id,product_id" });
  if (error) return { ok: false, error: "Snoozing is not set up in this database yet." };
  revalidatePath("/home");
  return { ok: true };
}

export async function unsnoozeReorder(productId: string): Promise<SnoozeResult> {
  if (!UUID_RE.test(String(productId))) return { ok: false, error: "That product could not be found." };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("reorder_snoozes").delete().eq("workspace_id", workspace.id).eq("product_id", productId);
  if (error) return { ok: false, error: "Could not end the snooze." };
  revalidatePath("/home");
  return { ok: true };
}
