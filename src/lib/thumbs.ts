import type { SupabaseClient } from "@supabase/supabase-js";

const chunk = <T,>(list: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

/**
 * One-hour signed addresses for the main image of each product that has one, keyed by product id.
 * Looks files up in small batches so a long catalogue never makes an address too long.
 */
export async function productImageUrls(
  supabase: SupabaseClient,
  workspaceId: string,
  products: { id: string; primary_image_file_id: string | null }[],
): Promise<Map<string, string>> {
  const fileToProduct = new Map<string, string>();
  for (const p of products) if (p.primary_image_file_id) fileToProduct.set(p.primary_image_file_id, p.id);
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
