"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";

const MAX = 200;
const clean = (ids: unknown): string[] => [...new Set((Array.isArray(ids) ? ids : []).map(String).filter((id) => UUID_RE.test(id)))];
const refresh = () => { revalidatePath("/catalogue"); revalidatePath("/inventory"); };

/** Archive (or restore) products, one or many. Archived products are hidden from the Catalogue and the order pickers but kept (decision 153). */
export async function archiveProducts(ids: string[], archive: boolean): Promise<{ ok: boolean; changed: number; message?: string }> {
  const list = clean(ids);
  if (list.length === 0) return { ok: false, changed: 0, message: "Nothing is selected." };
  if (list.length > MAX) return { ok: false, changed: 0, message: `Choose at most ${MAX} products at a time.` };
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("set_products_archived", { p_workspace: workspace.id, p_ids: list, p_archive: !!archive });
  if (error) return { ok: false, changed: 0, message: "That could not be saved. Please try again." };
  refresh();
  return { ok: true, changed: Number(data ?? 0) };
}

/** Delete products nothing depends on. Returns how many were deleted and which were kept (still used by orders, stock and so on). */
export async function deleteProducts(ids: string[]): Promise<{ ok: boolean; deleted: number; kept: string[]; message?: string }> {
  const list = clean(ids);
  if (list.length === 0) return { ok: false, deleted: 0, kept: [], message: "Nothing is selected." };
  if (list.length > MAX) return { ok: false, deleted: 0, kept: [], message: `Choose at most ${MAX} products at a time.` };
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("delete_products", { p_workspace: workspace.id, p_ids: list });
  if (error) return { ok: false, deleted: 0, kept: [], message: "That could not be deleted. Please try again." };
  const kept = ((data ?? []) as string[]).map(String);
  refresh();
  return { ok: true, deleted: list.length - kept.length, kept };
}
