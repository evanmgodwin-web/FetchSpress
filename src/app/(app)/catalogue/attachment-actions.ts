"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { DOC_TYPES, MAX_FILE_BYTES } from "@/lib/files";
import { requireWorkspace } from "@/lib/workspace";

type Uploaded = { id: string; path: string; name: string; type: string; size: number };

/** Registers an uploaded file as an attachment of a product. Returns a message on failure, null on success. */
export async function addProductAttachment(productId: string, _label: string, file: Uploaded): Promise<string | null> {
  if (!UUID_RE.test(productId) || !UUID_RE.test(file.id)) return "That file could not be saved.";
  if (!DOC_TYPES.includes(file.type) || file.size <= 0 || file.size > MAX_FILE_BYTES) return "That file type or size is not allowed.";
  const { supabase, workspace } = await requireWorkspace();
  if (!file.path.startsWith(`${workspace.id}/${file.id}/`)) return "That file could not be saved.";
  const ins = await supabase.from("files").insert({
    id: file.id, workspace_id: workspace.id, purpose: "product_attachment", storage_path: file.path,
    original_name: file.name, content_type: file.type, size_bytes: file.size, product_id: productId,
  });
  if (ins.error) return friendlyDbError(ins.error, "This file");
  revalidatePath(`/catalogue/${productId}`);
  return null;
}

/** Removes an attachment from a product's list. The stored file is kept. */
export async function removeProductAttachment(productId: string, fileId: string): Promise<void> {
  if (!UUID_RE.test(productId) || !UUID_RE.test(fileId)) return;
  const { supabase, workspace } = await requireWorkspace();
  await supabase.from("files").update({ removed_at: new Date().toISOString() })
    .eq("workspace_id", workspace.id).eq("id", fileId).eq("product_id", productId).eq("purpose", "product_attachment");
  revalidatePath(`/catalogue/${productId}`);
}
