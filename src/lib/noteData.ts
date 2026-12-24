import type { SupabaseClient } from "@supabase/supabase-js";
import { orderRefs } from "@/lib/noteRefs";

/**
 * What a record page needs beside its note: whether it is flagged important, and where the order numbers in it lead. The flag
 * is read on its own, so the page still opens if its column has not been added to the database yet (canFlag is then false).
 */
export async function loadNoteExtras(supabase: SupabaseClient, ws: string, table: "orders" | "suppliers" | "products", id: string, notes: string | null) {
  const numbers = orderRefs(notes ?? "");
  const [flag, found] = await Promise.all([
    supabase.from(table).select("notes_important").eq("workspace_id", ws).eq("id", id).maybeSingle(),
    numbers.length ? supabase.from("orders").select("id, order_number").eq("workspace_id", ws).in("order_number", numbers) : Promise.resolve({ data: [] }),
  ]);
  const links: Record<string, string> = {};
  for (const o of (found.data ?? []) as { id: string; order_number: string }[]) links[o.order_number] = o.id;
  return { important: !!notes && !!(flag.data as { notes_important: boolean } | null)?.notes_important, canFlag: !flag.error, links };
}
