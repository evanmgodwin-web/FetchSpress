// An uploaded sales file before it is saved (decision 286): the listings it holds, worked out in the browser.
import type { SaleRow } from "@/lib/etsySales";
import { skuMatch } from "@/lib/listingMatch";

export type Listing = { id: string; channel?: "etsy" | "shopify"; listing_id: string; title: string; variation: string; sku: string; product_id: string | null; pieces_per_sale: number; ignored: boolean; matched_by: "sku" | "you" | null; sold: number; revenue: number | string };
export type Choice = { product_id: string | null; pieces_per_sale: number; ignored: boolean; matched_by: "sku" | "you" | null };
export type ListingChange = { productId?: string | null; pieces?: number; ignored?: boolean };

export const listingKey = (l: { listing_id: string; variation: string }) => JSON.stringify([l.listing_id, l.variation]);

/** Adds rows to those already waiting; a line number seen twice counts once. */
export function mergeRows(had: SaleRow[], more: SaleRow[]): SaleRow[] {
  return [...new Map([...had, ...more].map((r) => [r.line_id, r])).values()];
}

/** One listing per listing and variation in the rows, carrying any saved link, else an exact SKU link, then what the person chose here. */
export function draftListings(rows: SaleRow[], saved: Listing[], products: { id: string; sku: string; archived: boolean }[], choices: Record<string, Choice>): Listing[] {
  const before = new Map(saved.map((l) => [listingKey(l), l]));
  const out = new Map<string, Listing>();
  for (const r of rows) {
    const key = listingKey(r);
    let l = out.get(key);
    if (!l) {
      const old = before.get(key);
      const sku = r.sku || old?.sku || "";
      const found = !old?.matched_by && !old?.product_id && !old?.ignored ? skuMatch(sku, products) : null;
      l = {
        id: old?.id ?? key, listing_id: r.listing_id, variation: r.variation, title: r.title || old?.title || "", sku,
        product_id: old?.product_id ?? found, matched_by: found ? "sku" : old?.matched_by ?? null,
        pieces_per_sale: old?.pieces_per_sale ?? 1, ignored: old?.ignored ?? false, sold: 0, revenue: 0,
      };
      Object.assign(l, choices[key]);
      out.set(key, l);
    }
    l.sold += r.quantity;
    l.revenue = Math.round((Number(l.revenue) + r.revenue) * 100) / 100;
  }
  return [...out.values()];
}

/** What a listing becomes after a change made by a person. */
export function applyChange(l: Listing, c: ListingChange): Choice {
  const next: Choice = { product_id: l.product_id, pieces_per_sale: l.pieces_per_sale, ignored: l.ignored, matched_by: l.matched_by };
  if (c.productId !== undefined) Object.assign(next, { product_id: c.productId, matched_by: "you", ignored: false });
  if (c.ignored !== undefined) Object.assign(next, { ignored: c.ignored, matched_by: "you", ...(c.ignored ? { product_id: null } : {}) });
  if (c.pieces !== undefined && Number.isInteger(c.pieces) && c.pieces >= 1 && c.pieces <= 1000) next.pieces_per_sale = c.pieces;
  return next;
}

/**
 * How many pieces one sale of a listing looks to be, from its wording ("Set of 5", "3x", or an option such as "6 cases").
 * Only a starting value: it is shown to the person before they confirm a link (decision 290).
 */
export function guessPieces(title: string, variation: string): number {
  const read = (text: string, more: boolean) => {
    const m = /\bset of (\d+)\b|\b(\d+)[- ]pack\b|\bpack of (\d+)\b|\b(\d+)x(?![a-z0-9])/i.exec(text) ?? (more ? /\b(\d+) cases?\b/i.exec(text) : null);
    const n = Number(m?.slice(1).find(Boolean) ?? 0);
    return n >= 1 && n <= 1000 ? n : 0;
  };
  // The option the buyer chose says more than the listing's title.
  return read(variation, true) || read(title, false) || 1;
}
