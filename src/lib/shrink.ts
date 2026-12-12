/** Shrinks a photo to a JPEG no larger than maxSide pixels. Returns null when the browser cannot read the file (for example HEIC outside Safari). */
export async function shrink(file: File, maxSide: number, quality = 0.85): Promise<Blob | null> {
  try {
    // Big photos: let the browser resize while decoding (much faster and lighter than decoding all pixels first).
    let bitmap: ImageBitmap | null = null;
    if (file.size > 400_000) {
      try { bitmap = await createImageBitmap(file, { resizeWidth: maxSide, resizeQuality: "medium" }); } catch { bitmap = null; }
    }
    if (!bitmap) bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  } catch {
    return null;
  }
}

