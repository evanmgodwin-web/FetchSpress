"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { importance } from "@/lib/noteFlag";
import { requireWorkspace } from "@/lib/workspace";

/** Saves (or clears) a product's notes from the product page without opening Edit product. Returns a message on failure, null on success. */
export async function setProductNotes(formData: FormData): Promise<string | null> {
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return "That product could not be found.";
  const notes = String(formData.get("notes") ?? "").trim();
  if (notes.length > 5000) return "Notes can be up to 5,000 characters.";
  const { supabase } = await requireWorkspace();
  const upd = await supabase.from("products").update({ notes: notes || null, ...importance(formData, notes) }).eq("id", id);
  if (upd.error) return friendlyDbError(upd.error, "This product");
  revalidatePath(`/catalogue/${id}`);
  return null;
}
