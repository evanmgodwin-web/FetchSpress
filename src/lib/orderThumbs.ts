import type { SupabaseClient } from "@supabase/supabase-js";
import { productImageUrls } from "@/lib/thumbs";

export type OrderThumb = { name: string; url: string | null };
/** The first few products of an order for its card, and how many lines there are in all (decision 161). */
export type OrderThumbs = { total: number; items: OrderThumb[] };

const chunk = <T,>(list: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

/** How many pictures an order card shows before "+N". */
export const THUMBS_SHOWN = 5;

/**
 * For each order, its first lines (in the order they were added) as picture + name, and the line count. Products with no picture
 * come back with a null address and the card draws the initial-letter avatar. Reads only the orders given (one page of the list).
 */
export async function loadOrderThumbs(supabase: SupabaseClient, workspaceId: string, orderIds: string[]): Promise<Map<string, OrderThumbs>> {
  const out = new Map<string, OrderThumbs>();
  if (orderIds.length === 0) return out;
  type Line = { order_id: string; product_id: string | null; product_name_snapshot: string };
  const lines: Line[] = [];
  for (const ids of chunk(orderIds, 25)) {
    const res = await supabase.from("order_lines").select("order_id, product_id, product_name_snapshot")
      .eq("workspace_id", workspaceId).in("order_id", ids).order("created_at").order("id").limit(2000);
    if (!res.error) lines.push(...((res.data ?? []) as Line[]));
  }
  const byOrder = new Map<string, Line[]>();
  for (const l of lines) byOrder.set(l.order_id, [...(byOrder.get(l.order_id) ?? []), l]);

  const shown = new Map<string, Line[]>();
  const productIds = new Set<string>();
  for (const [oid, ls] of byOrder) {
    const first = ls.slice(0, THUMBS_SHOWN);
    shown.set(oid, first);
    for (const l of first) if (l.product_id) productIds.add(l.product_id);
  }
  const files = new Map<string, string | null>();
  for (const ids of chunk([...productIds], 50)) {
    const res = await supabase.from("products").select("id, primary_image_file_id").eq("workspace_id", workspaceId).in("id", ids);
    for (const p of (res.error ? [] : (res.data ?? [])) as { id: string; primary_image_file_id: string | null }[]) files.set(p.id, p.primary_image_file_id);
  }
  const urls = await productImageUrls(supabase, workspaceId, [...files].map(([id, f]) => ({ id, primary_image_file_id: f })));
  for (const [oid, first] of shown) {
    out.set(oid, {
      total: byOrder.get(oid)?.length ?? 0,
      items: first.map((l) => ({ name: l.product_name_snapshot, url: (l.product_id && urls.get(l.product_id)) || null })),
    });
  }
  return out;
}
