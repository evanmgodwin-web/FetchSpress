"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { IMAGE_TYPES, MAX_FILE_BYTES } from "@/lib/files";
import { requireWorkspace } from "@/lib/workspace";

type Uploaded = { id: string; path: string; name: string; type: string; size: number };

/** Registers an uploaded photo for a supplier and makes it the contact photo. Returns a message on failure, null on success. */
export async function setSupplierPhoto(supplierId: string, file: Uploaded): Promise<string | null> {
  if (!UUID_RE.test(supplierId) || !UUID_RE.test(file.id)) return "That photo could not be saved.";
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type) || file.size <= 0 || file.size > MAX_FILE_BYTES) return "That photo type or size is not allowed.";
  const { supabase, workspace } = await requireWorkspace();
  if (!file.path.startsWith(`${workspace.id}/${file.id}/`)) return "That photo could not be saved.";
  const ins = await supabase.from("files").insert({
    id: file.id, workspace_id: workspace.id, purpose: "supplier_contact_photo", storage_path: file.path,
    original_name: file.name, content_type: file.type, size_bytes: file.size, supplier_id: supplierId,
  });
  if (ins.error) return friendlyDbError(ins.error, "This photo");
  const upd = await supabase.from("suppliers").update({ contact_photo_file_id: file.id }).eq("id", supplierId);
  if (upd.error) return friendlyDbError(upd.error, "This supplier");
  revalidatePath(`/suppliers/${supplierId}`);
  revalidatePath("/suppliers");
  return null;
}

/** Removes the contact photo from a supplier. The file itself stays stored. */
export async function clearSupplierPhoto(supplierId: string): Promise<string | null> {
  if (!UUID_RE.test(supplierId)) return "That supplier could not be found.";
  const { supabase } = await requireWorkspace();
  const upd = await supabase.from("suppliers").update({ contact_photo_file_id: null }).eq("id", supplierId);
  if (upd.error) return friendlyDbError(upd.error, "This supplier");
  revalidatePath(`/suppliers/${supplierId}`);
  revalidatePath("/suppliers");
  return null;
}
