import type { ChipTone } from "@/components/Chip";

/** A product's stock as the previews know it. `onOrder` is set when a low product is already on an In production or Shipped order. */
export type StockState = { cartons: number; status: string; onOrder?: { orderId: string; number: string; shipped: boolean; late?: boolean } };

const STOCK: Record<string, { label: string; tone: ChipTone }> = {
  none: { label: "No stock recorded", tone: "neutral" }, out: { label: "Out of stock · reorder", tone: "bad" },
  reorder: { label: "Reorder", tone: "bad" }, ok: { label: "In stock", tone: "good" },
};
/** The stock chip at the top of a product's preview (Catalogue and Inventory): a low product that is already on an order reads "On order" or "Arriving" and links to that order. */
export function stockChip(st: StockState): { label: string; tone: ChipTone; href?: string } {
  const base = STOCK[st.status] ?? STOCK.none;
  if (!st.onOrder) return base;
  const word = st.onOrder.shipped ? (st.onOrder.late ? "Shipped, late" : "Arriving") : st.onOrder.late ? "On order, late" : "On order";
  const href = `/orders/${st.onOrder.orderId}`;
  return st.status === "out" ? { label: `Out of stock · ${word.toLowerCase()}`, tone: "bad", href } : { label: word, tone: st.onOrder.late ? "bad" : "info", href };
}
