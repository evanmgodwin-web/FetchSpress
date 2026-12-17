import type { SupabaseClient } from "@supabase/supabase-js";
import type { Membership } from "@/lib/memberships";

/** Each product's category memberships (decision 156), looked up for the given products only. */
export async function loadMemberships(supabase: SupabaseClient, workspaceId: string, productIds: string[]): Promise<Map<string, Membership[]>> {
  const out = new Map<string, Membership[]>();
  const ids = [...new Set(productIds)];
  for (let i = 0; i < ids.length; i += 50) {
    const res = await supabase.from("product_categories").select("product_id, category_id, subcategory_id").eq("workspace_id", workspaceId).in("product_id", ids.slice(i, i + 50));
    for (const r of (res.error ? [] : (res.data ?? [])) as { product_id: string; category_id: string; subcategory_id: string | null }[]) {
      const list = out.get(r.product_id) ?? [];
      list.push({ categoryId: r.category_id, subcategoryId: r.subcategory_id });
      out.set(r.product_id, list);
    }
  }
  return out;
}
