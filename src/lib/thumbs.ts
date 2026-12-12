import type { SupabaseClient } from "@supabase/supabase-js";

const chunk = <T,>(list: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

/**
 * One-hour signed addresses for the picture of each owner (product or supplier) that has one, keyed by owner id.
 * Looks files up in small batches so a long list never makes an address too long.
 */
export async function imageUrlsByOwner(
  supabase: SupabaseClient,
  workspaceId: string,
  owners: { id: string; fileId: string | null }[],
): Promise<Map<string, string>> {
  const fileToProduct = new Map<string, string>();
  for (const p of owners) if (p.fileId) fileToProduct.set(p.fileId, p.id);
  const result = new Map<string, string>();
  if (fileToProduct.size === 0) return result;

  const pathToProduct = new Map<string, string>();
  for (const ids of chunk([...fileToProduct.keys()], 100)) {
    const { data } = await supabase.from("files").select("id, storage_path").eq("workspace_id", workspaceId).in("id", ids);
    for (const f of (data ?? []) as { id: string; storage_path: string }[]) {
      const pid = fileToProduct.get(f.id);
      if (pid) pathToProduct.set(f.storage_path, pid);
    }
  }
  for (const paths of chunk([...pathToProduct.keys()], 200)) {
    const { data } = await supabase.storage.from("workspace-files").createSignedUrls(paths, 3600);
    for (const r of data ?? []) {
      const pid = r.path ? pathToProduct.get(r.path) : undefined;
      if (pid && r.signedUrl) result.set(pid, r.signedUrl);
    }
  }
  return result;
}

/** Main image addresses for products, keyed by product id. */
export function productImageUrls(supabase: SupabaseClient, workspaceId: string, products: { id: string; primary_image_file_id: string | null }[]) {
  return imageUrlsByOwner(supabase, workspaceId, products.map((p) => ({ id: p.id, fileId: p.primary_image_file_id })));
}

/** Contact photo addresses for suppliers, keyed by supplier id. */
export function supplierPhotoUrls(supabase: SupabaseClient, workspaceId: string, suppliers: { id: string; contact_photo_file_id: string | null }[]) {
  return imageUrlsByOwner(supabase, workspaceId, suppliers.map((s) => ({ id: s.id, fileId: s.contact_photo_file_id })));
}
