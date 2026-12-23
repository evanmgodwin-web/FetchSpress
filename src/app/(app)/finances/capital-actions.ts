"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/workspace";
import { todayIn } from "@/lib/forecast";
import { failFields, failTo, friendlyDbError, parseMoney, text } from "@/lib/forms";
import { ESTIMATE_COLUMNS, normalise, refreshWorkingCapital, type StoredEstimate } from "@/lib/workingCapitalRun";
import { APPROACH_KEYS, type Approach } from "@/lib/workingCapital";

const REFRESH_GAP_MS = 2 * 60 * 1000; // the Refresh button waits two minutes between calls, to keep the cost small

export type CapitalResult = { ok: true; estimate: StoredEstimate } | { ok: false; error: string };

/** The Refresh button on the Working capital tab, and the first estimate when there is none yet (decision 210). */
export async function refreshCapital(reason: "manual" | "first_view"): Promise<CapitalResult> {
  const { supabase, workspace } = await requireWorkspace();
  const last = await supabase.from("working_capital_estimates").select(ESTIMATE_COLUMNS).eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (last.error) return { ok: false, error: "The working capital estimate is not set up in this database yet." };
  const prev = last.data as unknown as StoredEstimate | null;
  if (prev && reason === "manual" && Date.now() - new Date(prev.created_at).getTime() < REFRESH_GAP_MS) return { ok: false, error: "Refreshed a moment ago. Try again in a minute or two." };
  if (prev && reason === "first_view") return { ok: true, estimate: normalise(prev) };
  const est = await refreshWorkingCapital(supabase, workspace, todayIn(workspace.timezone), reason);
  if (!est) return { ok: false, error: "Add some products to the catalogue first, then the estimate can be worked out." };
  revalidatePath("/finances");
  return { ok: true, estimate: est };
}

/**
 * The Conservative / Moderate / Aggressive switch (decision 224): saves the workspace's approach, then works out a new
 * estimate with it (saved as its own row, so the history shows the change). Nothing waits on the two-minute Refresh gap.
 */
export async function setCapitalApproach(approach: Approach): Promise<CapitalResult> {
  if (!APPROACH_KEYS.includes(approach)) return { ok: false, error: "Choose Conservative, Moderate or Aggressive." };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("working_capital_settings").upsert({ workspace_id: workspace.id, approach, updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
  if (error) return { ok: false, error: friendlyDbError(error, "The approach") };
  const est = await refreshWorkingCapital(supabase, workspace, todayIn(workspace.timezone), "approach");
  revalidatePath("/finances");
  if (!est) return { ok: false, error: "Add some products to the catalogue first, then the estimate can be worked out." };
  return { ok: true, estimate: est };
}

/** Saves the amount the person has set aside in their working-capital account (an in-place edit, decision 127). */
export async function saveCapitalSaved(formData: FormData): Promise<void> {
  const here = "/finances";
  const raw = text(formData, "saved");
  const amount = parseMoney(raw, 2, "Amount set aside");
  if (amount.error) return failFields(here, { saved: amount.error });
  if (amount.value === null) return failFields(here, { saved: "Enter the amount you have set aside (0 if none yet)." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("working_capital_settings").upsert({ workspace_id: workspace.id, saved_amount: amount.value, updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
  if (error) return failTo(here, friendlyDbError(error, "The amount set aside"));
  revalidatePath(here);
  return redirect(here);
}
