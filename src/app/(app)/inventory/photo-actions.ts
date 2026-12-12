"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { MAX_FILE_BYTES } from "@/lib/files";
import { createClient } from "@/lib/supabase/server";
import { requireWorkspace } from "@/lib/workspace";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/** Makes a phone capture link for one product line and returns the address to show as a QR code. */
export async function startCapture(lineId: string): Promise<{ url: string; expiresAt: string } | { error: string }> {
  if (!UUID_RE.test(lineId)) return { error: "That product line could not be found." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_capture_link", { p_line_id: lineId });
  if (error) return { error: friendlyDbError(error, "The phone link") };
  const r = data as { link: string; expires_at: string };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  return { url: `${proto}://${host}/capture/${r.link}`, expiresAt: r.expires_at };
}

/** Ends the live phone link for a line (the QR code stops working). */
export async function endCapture(lineId: string): Promise<void> {
  if (!UUID_RE.test(lineId)) return;
  const supabase = await createClient();
  await supabase.rpc("end_capture_links", { p_line_id: lineId });
}

type Uploaded = { path: string; type: string; size: number };

/** Registers a photo that was uploaded from this computer. Returns a message on failure, null on success. */
export async function addReceiptPhoto(receiptId: string, lineId: string, file: Uploaded): Promise<string | null> {
  if (!UUID_RE.test(lineId) || !UUID_RE.test(receiptId)) return "That photo could not be saved.";
  if (!PHOTO_TYPES.includes(file.type) || file.size <= 0 || file.size > MAX_FILE_BYTES) return "That photo type or size is not allowed.";
  const { supabase, workspace } = await requireWorkspace();
  if (!file.path.startsWith(`${workspace.id}/receipts/${receiptId}/`)) return "That photo could not be saved.";
  const { error } = await supabase.rpc("add_receipt_photo", { p_line_id: lineId, p_path: file.path, p_content_type: file.type, p_size: file.size });
  if (error) return friendlyDbError(error, "This photo");
  revalidatePath(`/inventory/receipts/${receiptId}`);
  return null;
}

/** Refreshes the receipt page (used while a phone is taking photos). */
export async function refreshReceipt(receiptId: string): Promise<void> {
  if (UUID_RE.test(receiptId)) revalidatePath(`/inventory/receipts/${receiptId}`);
}

/** Removes one photo from a receipt's list. The stored file is kept. Returns a message on failure, null on success. */
export async function removeReceiptPhoto(receiptId: string, photoId: string): Promise<string | null> {
  if (!UUID_RE.test(receiptId) || !UUID_RE.test(photoId)) return "That photo could not be found.";
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_receipt_photo", { p_photo_id: photoId });
  if (error) return friendlyDbError(error, "This photo");
  revalidatePath(`/inventory/receipts/${receiptId}`);
  revalidatePath("/inventory", "layout");
  return null;
}
