import type { SupabaseClient } from "@supabase/supabase-js";

const chunk = <T,>(list: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

// A signed address is different every time it is made, so a list that is built again (a search, a page change) would give every
// picture a new address and the browser would load them all again, which looks like a flicker. Addresses made by this server are
// kept and reused until they are about to expire, so the same picture keeps the same address. The file is looked up first as the
// signed-in person (RLS), so nobody gets an address for a picture they cannot see.
const SIGN_FOR = 3600;
const REUSE_UNTIL_LEFT = 900;
const signed = new Map<string, { url: string; expires: number }>();
const stillGood = (path: string) => { const e = signed.get(path); return e && e.expires - Date.now() / 1000 > REUSE_UNTIL_LEFT ? e.url : undefined; };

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
  const toSign: string[] = [];
  for (const [path, pid] of pathToProduct) {
    const url = stillGood(path);
    if (url) result.set(pid, url); else toSign.push(path);
  }
  for (const paths of chunk(toSign, 200)) {
    const { data } = await supabase.storage.from("workspace-files").createSignedUrls(paths, SIGN_FOR);
    for (const r of data ?? []) {
      const pid = r.path ? pathToProduct.get(r.path) : undefined;
      if (pid && r.signedUrl) { result.set(pid, r.signedUrl); signed.set(r.path as string, { url: r.signedUrl, expires: Date.now() / 1000 + SIGN_FOR }); }
    }
    if (signed.size > 5000) for (const k of [...signed.keys()].slice(0, 2500)) signed.delete(k); // keep it small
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
