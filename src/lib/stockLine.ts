/**
 * What a Catalogue product card says about stock (decision 245): the cartons on hand as the headline and a line like the one on an order card,
 * with a mark at the reorder line. A product is flagged to reorder at 1 carton or fewer (the rule in inventory_levels), so the mark sits at
 * REORDER_AT (the card does not say so in words). The note under the line is the last activity as MM/DD/YY. The line is full at STOCK_BAR_FULL cartons, so cards are comparable; more than that just reads as full.
 */
export const REORDER_AT = 1;
export const STOCK_BAR_FULL = 6;

export type StockLine = { big: string; pct: number; marker: number; tone: "ok" | "low" | "none"; note: string };

export function stockLine(
  lv: { cartons_on_hand: number; stock_status: "none" | "out" | "reorder" | "ok" } | undefined,
  lastActivity: string | null,
): StockLine | null {
  if (!lv) return null;
  const marker = Math.round((REORDER_AT / STOCK_BAR_FULL) * 1000) / 10;
  const n = lv.cartons_on_hand;
  const note = lastActivity ? `Last activity ${lastActivity}` : "No activity yet";
  if (lv.stock_status === "none") return { big: "—", pct: 0, marker, tone: "none", note };
  const pct = n <= 0 ? 0 : Math.max(3, Math.min(100, Math.round((n / STOCK_BAR_FULL) * 100)));
  return { big: `${Math.max(n, 0)} ${n === 1 ? "carton" : "cartons"}`, pct, marker, tone: lv.stock_status === "ok" ? "ok" : "low", note };
}
