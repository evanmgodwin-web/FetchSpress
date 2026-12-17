// What the browser remembers about the latest import so the person can undo it from the product list (decision 79).
// It is kept in sessionStorage: it lasts for this browser tab only, which is what "undo during this session" means.
export type PrevValues = { name: string; gtin: string | null; msrp: number | null; category_id: string | null; subcategory_id: string | null;
  /** The product's whole list of categories before the import (decision 156), as the database function takes it. */
  memberships?: { c: string; s: string | null }[] };
export type CreatedItem = { id: string; sku: string };
export type UpdatedItem = { id: string; sku: string; prev: PrevValues; rowVersion: number };
export type ImageItem = { productId: string; fileId: string; rowVersion: number };
export type UndoRecord = {
  at: string;
  created: CreatedItem[];
  updated: UpdatedItem[];
  images: ImageItem[];       // images this import added (only to products that had none)
  categories: string[];      // categories this import created
  subcategories: string[];
};

export const UNDO_KEY = "fetchspress.importUndo";
export const emptyUndo = (): UndoRecord => ({ at: new Date().toISOString(), created: [], updated: [], images: [], categories: [], subcategories: [] });
export const undoSize = (r: UndoRecord) => r.created.length + r.updated.length + r.images.length;

export function saveUndo(workspaceId: string, r: UndoRecord): boolean {
  try { sessionStorage.setItem(`${UNDO_KEY}.${workspaceId}`, JSON.stringify(r)); return true; } catch { return false; }
}
export function loadUndo(workspaceId: string): UndoRecord | null {
  try {
    const raw = sessionStorage.getItem(`${UNDO_KEY}.${workspaceId}`);
    if (!raw) return null;
    const r = JSON.parse(raw) as UndoRecord;
    return Array.isArray(r.created) && Array.isArray(r.updated) && Array.isArray(r.images) ? r : null;
  } catch { return null; }
}
export function clearUndo(workspaceId: string): void {
  try { sessionStorage.removeItem(`${UNDO_KEY}.${workspaceId}`); } catch { /* nothing to clear */ }
}
