/** Shared rules for uploaded files (kept in step with the bucket limits in migration 20261203000800). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"] as const;

/** A storage-safe file name: letters, digits, dot, dash, underscore only; never empty; capped in length. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").replace(/-+/g, "-");
  const trimmed = cleaned.slice(-80);
  return trimmed === "" ? "file" : trimmed;
}

export function storagePath(workspaceId: string, fileId: string, name: string): string {
  return `${workspaceId}/${fileId}/${safeFileName(name)}`;
}

/** Types allowed for order documents (the browser sometimes leaves the type empty for spreadsheets, so the file extension is used as a fallback). */
export const DOC_MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", csv: "text/csv", txt: "text/plain",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
export const DOC_TYPES = Object.values(DOC_MIME_BY_EXT).filter((v, i, a) => a.indexOf(v) === i);
export const DOC_ACCEPT = Object.keys(DOC_MIME_BY_EXT).map((e) => `.${e}`).join(",");

export function docMimeType(name: string, browserType: string): string | null {
  if (browserType && DOC_TYPES.includes(browserType)) return browserType;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return DOC_MIME_BY_EXT[ext] ?? null;
}

/** Labels for order documents, in the order shown in the picker. */
export const DOCUMENT_TYPES = [
  { value: "invoice", label: "Invoice" },
  { value: "packing_list", label: "Packing list" },
  { value: "bill_of_lading", label: "Bill of lading" },
  { value: "receipt", label: "Receipt" },
  { value: "other", label: "Other" },
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number]["value"];
export function documentTypeLabel(v: string | null): string {
  return DOCUMENT_TYPES.find((d) => d.value === v)?.label ?? "Document";
}
export function fileSizeLabel(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Carton photos: file extension for a photo's content type (the database only accepts these four). */
export const PHOTO_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };
export function photoPath(workspaceId: string, receiptId: string, photoId: string, contentType: string, linkId?: string): string {
  const ext = PHOTO_EXT[contentType] ?? "jpg";
  return linkId ? `${workspaceId}/receipts/${receiptId}/${linkId}/${photoId}.${ext}` : `${workspaceId}/receipts/${receiptId}/${photoId}.${ext}`;
}
