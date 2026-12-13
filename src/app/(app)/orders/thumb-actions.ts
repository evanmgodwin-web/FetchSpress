"use server";

import { UUID_RE } from "@/lib/format";
import { productImageUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";

/**
 * Picture addresses for a few products, keyed by product id, for the new-order screen (decision 87).
 * Products without a picture are left out. Asked for only the products on screen, so a large catalogue stays quick to open.
 */
export async function productThumbnails(ids: string[]): Promise<Record<string, string>> {
  if (!Array.isArray(ids)) return {};
  const wanted = [...new Set(ids.map(String).filter((id) => UUID_RE.test(id)))].slice(0, 80);
  if (wanted.length === 0) return {};
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("products").select("id, primary_image_file_id").eq("workspace_id", workspace.id).in("id", wanted);
  const urls = await productImageUrls(supabase, workspace.id, (data ?? []) as { id: string; primary_image_file_id: string | null }[]);
  return Object.fromEntries(urls);
}
