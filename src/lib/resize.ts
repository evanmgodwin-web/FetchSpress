import sharp from "sharp";

/** A WebP copy no larger than maxSide, turned the way the camera meant. Null when the picture cannot be read (HEIC, for one). */
export async function resizePicture(bytes: Uint8Array, maxSide: number): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await sharp(bytes).rotate().resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer());
  } catch {
    return null;
  }
}
