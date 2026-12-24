"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { IMAGE_TYPES, MAX_FILE_BYTES } from "@/lib/files";
import { requireWorkspace } from "@/lib/workspace";

type Uploaded = { id: string; path: string; name: string; type: string; size: number };

/** Registers an uploaded photo for a product and makes it the main image. Returns a message on failure, null on success. */
export async function setProductImage(productId: string, file: Uploaded): Promise<string | null> {
  if (!UUID_RE.test(productId) || !UUID_RE.test(file.id)) return "That image could not be saved.";
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type) || file.size <= 0 || file.size > MAX_FILE_BYTES) return "That image type or size is not allowed.";
  const { supabase, workspace } = await requireWorkspace();
  if (!file.path.startsWith(`${workspace.id}/${file.id}/`)) return "That image could not be saved.";
  const ins = await supabase.from("files").insert({
    id: file.id, workspace_id: workspace.id, purpose: "product_image", storage_path: file.path,
    original_name: file.name, content_type: file.type, size_bytes: file.size, product_id: productId,
  });
  if (ins.error) return friendlyDbError(ins.error, "This image");
  const upd = await supabase.from("products").update({ primary_image_file_id: file.id }).eq("id", productId);
  if (upd.error) return friendlyDbError(upd.error, "This product");
  revalidatePath(`/catalogue/${productId}`);
  revalidatePath(`/catalogue/${productId}/edit`);
  revalidatePath("/catalogue");
  return null;
}

/** Removes the main image from a product. The file itself stays stored. */
export async function clearProductImage(productId: string): Promise<string | null> {
  if (!UUID_RE.test(productId)) return "That product could not be found.";
  const { supabase } = await requireWorkspace();
  const upd = await supabase.from("products").update({ primary_image_file_id: null }).eq("id", productId);
  if (upd.error) return friendlyDbError(upd.error, "This product");
  revalidatePath(`/catalogue/${productId}`);
  revalidatePath(`/catalogue/${productId}/edit`);
  revalidatePath("/catalogue");
  return null;
}
