/**
 * The two sizes a picture is served in (decision 325): "thumb" for lists, cards and quick views, "large" for the product page.
 * The longest side is at most this many pixels. Originals are kept as they are.
 */
export const PICTURE_SIZES = { thumb: 400, large: 1600 } as const;
export type PictureSize = keyof typeof PICTURE_SIZES;

/** A picture's address. It never changes for the same file, so the browser keeps its copy instead of downloading it again. */
export const pictureUrl = (fileId: string, size: PictureSize = "thumb"): string => `/img/${fileId}?s=${size}`;

/** Where the smaller copy of a file is stored. The read rule for "<workspace>/variants/" is migration 20261231001000. */
export const variantPath = (workspaceId: string, fileId: string, size: PictureSize): string => `${workspaceId}/variants/${fileId}/${size}.webp`;
