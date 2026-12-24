"use server";

import { revalidatePath } from "next/cache";
import type { SaleRow } from "@/lib/etsySales";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

export type ImportSalesResult = { ok: true; added: number; updated: number; matched: number } | { ok: false; error: string };

/** One batch of an Etsy sales file (decision 284). The database checks membership and every value again. */
export async function importSales(rows: SaleRow[]): Promise<ImportSalesResult> {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) return { ok: false, error: "Nothing to import." };
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("import_channel_sales", { p_workspace_id: workspace.id, p_channel: "etsy", p_rows: rows });
  if (error) return { ok: false, error: friendlyDbError(error, "The sales file") };
  revalidatePath("/finances");
  return { ok: true, ...(data as { added: number; updated: number; matched: number }) };
}

/** Says which product a listing sells (or none), how many pieces one sale is, or that it is not a product to track. */
export async function setListing(id: string, change: { productId?: string | null; pieces?: number; ignored?: boolean }): Promise<{ ok: boolean; error?: string }> {
  if (!UUID_RE.test(id) || (change.productId && !UUID_RE.test(change.productId))) return { ok: false, error: "That listing could not be found." };
  const set: Record<string, unknown> = {};
  if (change.productId !== undefined) Object.assign(set, { product_id: change.productId, matched_by: "you", ignored: false });
  if (change.ignored !== undefined) Object.assign(set, { ignored: change.ignored, matched_by: "you", ...(change.ignored ? { product_id: null } : {}) });
  if (change.pieces !== undefined) {
    if (!Number.isInteger(change.pieces) || change.pieces < 1 || change.pieces > 1000) return { ok: false, error: "Pieces per sale is a whole number from 1 to 1,000." };
    set.pieces_per_sale = change.pieces;
  }
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.from("channel_listings").update(set).eq("workspace_id", workspace.id).eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, error: error ? friendlyDbError(error, "The listing") : "That listing could not be found." };
  revalidatePath("/finances");
  return { ok: true };
}
