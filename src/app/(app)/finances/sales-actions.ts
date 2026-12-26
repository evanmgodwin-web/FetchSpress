"use server";

import { revalidatePath } from "next/cache";
import type { SaleRow } from "@/lib/etsySales";
import { UUID_RE } from "@/lib/format";
import { allRows } from "@/lib/pagedProducts";
import { listingKey, type Choice } from "@/lib/salesDraft";
import { friendlyDbError } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";
import { featureOn } from "@/lib/features";

const OFF = "Sales is not switched on for this workspace.";
const anySales = async () => (await featureOn("sales")) || (await featureOn("shopify_sales"));

export type ImportSalesResult = { ok: true; added: number; updated: number; matched: number } | { ok: false; error: string };

/** One batch of an Etsy sales file (decision 284). The database checks membership and every value again. */
export async function importSales(rows: SaleRow[]): Promise<ImportSalesResult> {
  if (!(await featureOn("sales"))) return { ok: false, error: OFF };
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) return { ok: false, error: "Nothing to import." };
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("import_channel_sales", { p_workspace_id: workspace.id, p_channel: "etsy", p_rows: rows });
  if (error) return { ok: false, error: friendlyDbError(error, "The sales file") };
  revalidatePath("/finances");
  return { ok: true, ...(data as { added: number; updated: number; matched: number }) };
}

type Change = { productId?: string | null; pieces?: number; ignored?: boolean };

/** Says which product a listing sells (or none), how many pieces one sale is, or that it is not a product to track. */
export async function setListing(id: string, change: Change): Promise<{ ok: boolean; error?: string }> {
  return setListings([id], change);
}

/** The same change for several listings at once (decision 290). */
export async function setListings(ids: string[], change: Change): Promise<{ ok: boolean; error?: string }> {
  if (!(await anySales())) return { ok: false, error: OFF };
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 1000 || ids.some((id) => !UUID_RE.test(id)) || (change.productId && !UUID_RE.test(change.productId))) return { ok: false, error: "That listing could not be found." };
  const set: Record<string, unknown> = {};
  if (change.productId !== undefined) Object.assign(set, { product_id: change.productId, matched_by: "you", ignored: false });
  if (change.ignored !== undefined) Object.assign(set, { ignored: change.ignored, matched_by: "you", ...(change.ignored ? { product_id: null } : {}) });
  if (change.pieces !== undefined) {
    if (!Number.isInteger(change.pieces) || change.pieces < 1 || change.pieces > 1000) return { ok: false, error: "Pieces per sale is a whole number from 1 to 1,000." };
    set.pieces_per_sale = change.pieces;
  }
  const { supabase, workspace } = await requireWorkspace();
  let found = 0;
  // Ids go in the request address, so they are sent a hundred at a time.
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("channel_listings").update(set).eq("workspace_id", workspace.id).in("id", ids.slice(i, i + 100)).select("id");
    if (error) return { ok: false, error: friendlyDbError(error, "The listing") };
    found += data?.length ?? 0;
  }
  if (!found) return { ok: false, error: "That listing could not be found." };
  revalidatePath("/finances");
  return { ok: true };
}

/** Writes what a person chose for listings while their file was unsaved (decision 286), once its sales are in. */
export async function saveChoices(choices: (Choice & { key: string })[]): Promise<{ ok: boolean; error?: string }> {
  if (!(await featureOn("sales"))) return { ok: false, error: OFF };
  if (!Array.isArray(choices) || choices.length > 1000 || choices.some((c) => c.product_id && !UUID_RE.test(c.product_id))) return { ok: false, error: "Those choices could not be saved." };
  const { supabase, workspace } = await requireWorkspace();
  const listings = await allRows<{ id: string; listing_id: string; variation: string; channel: string }>(supabase, "channel_listings", workspace.id, "id, listing_id, variation, channel");
  if (!listings) return { ok: false, error: "Those choices could not be saved." };
  const ids = new Map(listings.filter((l) => l.channel === "etsy").map((l) => [listingKey(l), l.id]));
  for (let i = 0; i < choices.length; i += 10) {
    const done = await Promise.all(choices.slice(i, i + 10).map(async (c) => {
      const id = ids.get(c.key);
      if (!id) return false;
      const { error } = await supabase.from("channel_listings")
        .update({ product_id: c.ignored ? null : c.product_id, ignored: c.ignored, pieces_per_sale: c.pieces_per_sale, matched_by: c.matched_by })
        .eq("workspace_id", workspace.id).eq("id", id);
      return !error;
    }));
    if (done.includes(false)) return { ok: false, error: "Some choices could not be saved. Save the import again." };
  }
  revalidatePath("/finances");
  return { ok: true };
}

/** The product lists' own fuzzy search (spelling slips, categories, barcodes), for choosing what a listing sells. */
export async function searchSaleProducts(query: string): Promise<string[]> {
  if (!(await anySales())) return [];
  const q = String(query ?? "").trim().slice(0, 100);
  if (!q) return [];
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.rpc("search_products", { p_workspace: workspace.id, p_query: q, p_limit: 100, p_offset: 0, p_archived: "active" });
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}
