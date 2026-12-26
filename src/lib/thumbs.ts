import type { SupabaseClient } from "@supabase/supabase-js";
import { pictureUrl, type PictureSize } from "@/lib/pictures";

/**
 * The address of each owner's (product or supplier) picture, keyed by owner id. The address is the app's own and stays the
 * same for the same file, so nothing is signed here and a list that is built again does not load its pictures again. The
 * /img route checks who is asking (decision 325).
 */
export async function imageUrlsByOwner(
  _supabase: SupabaseClient,
  _workspaceId: string,
  owners: { id: string; fileId: string | null }[],
  size: PictureSize = "thumb",
): Promise<Map<string, string>> {
  return new Map(owners.flatMap((o): [string, string][] => (o.fileId ? [[o.id, pictureUrl(o.fileId, size)]] : [])));
}

/** Main image addresses for products, keyed by product id. */
export function productImageUrls(supabase: SupabaseClient, workspaceId: string, products: { id: string; primary_image_file_id: string | null }[], size: PictureSize = "thumb") {
  return imageUrlsByOwner(supabase, workspaceId, products.map((p) => ({ id: p.id, fileId: p.primary_image_file_id })), size);
}

/** Contact photo addresses for suppliers, keyed by supplier id. */
export function supplierPhotoUrls(supabase: SupabaseClient, workspaceId: string, suppliers: { id: string; contact_photo_file_id: string | null }[]) {
  return imageUrlsByOwner(supabase, workspaceId, suppliers.map((s) => ({ id: s.id, fileId: s.contact_photo_file_id })));
}
