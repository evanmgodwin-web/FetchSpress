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
