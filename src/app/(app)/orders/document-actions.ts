"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { DOCUMENT_TYPES, DOC_TYPES, MAX_FILE_BYTES } from "@/lib/files";
import { requireWorkspace } from "@/lib/workspace";

type Uploaded = { id: string; path: string; name: string; type: string; size: number };

/** Registers an uploaded document on an order, with its type label. Returns a message on failure, null on success. */
export async function addOrderDocument(orderId: string, documentType: string, file: Uploaded): Promise<string | null> {
  if (!UUID_RE.test(orderId) || !UUID_RE.test(file.id)) return "That document could not be saved.";
  if (!DOCUMENT_TYPES.some((d) => d.value === documentType)) return "Choose what kind of document this is.";
  if (!DOC_TYPES.includes(file.type) || file.size <= 0 || file.size > MAX_FILE_BYTES) return "That file type or size is not allowed.";
  const { supabase, workspace } = await requireWorkspace();
  if (!file.path.startsWith(`${workspace.id}/${file.id}/`)) return "That document could not be saved.";
  const ins = await supabase.from("files").insert({
    id: file.id, workspace_id: workspace.id, purpose: "order_document", storage_path: file.path,
    original_name: file.name, content_type: file.type, size_bytes: file.size, order_id: orderId, document_type: documentType,
  });
  if (ins.error) return friendlyDbError(ins.error, "This document");
  revalidatePath(`/orders/${orderId}`);
  return null;
}

/** Removes a document from an order's list. The stored file is kept. */
export async function removeOrderDocument(orderId: string, fileId: string): Promise<void> {
  if (!UUID_RE.test(orderId) || !UUID_RE.test(fileId)) return;
  const { supabase, workspace } = await requireWorkspace();
  await supabase.from("files").update({ removed_at: new Date().toISOString() })
    .eq("workspace_id", workspace.id).eq("id", fileId).eq("order_id", orderId).eq("purpose", "order_document");
  revalidatePath(`/orders/${orderId}`);
}
