/** Which cost the margin figure uses for a product (requirements decision 17). Worked out when read; nothing is stored. */
export type PriceIn = { id: string; supplier_id: string; cost: number; use_for_margin: boolean; flagged_at: string | null };
export type LatestOrderLine = { order_id: string; order_number: string; supplier_id: string; unit_cost: number; created_at: string };
export type MarginBasis = {
  cost: number | null;
  source: "order" | "supplier" | "none";
  flagId: string | null; // the supplier price shown as ticked
  locked: boolean; // only one active price: nothing to choose
  picked: boolean; // the person's own choice is in effect
  order?: LatestOrderLine;
  supplierId?: string;
};

export function marginBasis(prices: PriceIn[], latest: LatestOrderLine | null): MarginBasis {
  const n = prices.length;
  const flagged = prices.find((p) => p.use_for_margin);
  if (latest) {
    // A tick made after the latest order was placed, on a different supplier, is the person's own choice and wins until the next order.
    if (flagged && n > 1 && flagged.supplier_id !== latest.supplier_id && flagged.flagged_at !== null && flagged.flagged_at > latest.created_at) {
      return { cost: flagged.cost, source: "supplier", flagId: flagged.id, locked: false, picked: true, order: latest, supplierId: flagged.supplier_id };
    }
    const row = prices.find((p) => p.supplier_id === latest.supplier_id);
    return { cost: latest.unit_cost, source: "order", flagId: row?.id ?? null, locked: n < 2, picked: false, order: latest, supplierId: latest.supplier_id };
  }
  if (n === 1) return { cost: prices[0].cost, source: "supplier", flagId: prices[0].id, locked: true, picked: false, supplierId: prices[0].supplier_id };
  if (flagged) return { cost: flagged.cost, source: "supplier", flagId: flagged.id, locked: false, picked: false, supplierId: flagged.supplier_id };
  return { cost: null, source: "none", flagId: null, locked: false, picked: false };
}

export function marginPct(msrp: number | null, cost: number | null): number | null {
  if (cost === null || msrp === null || !(msrp > 0)) return null;
  return ((msrp - cost) / msrp) * 100;
}

/** Help text for the "Use for margin" tick (from the prototype). */
export const MARGIN_TIP = "Margin uses the unit cost from this product's latest order (canceled orders are left out), and that order's supplier is ticked. With two or more suppliers you can tick a different one; your choice holds until the next order, then the tick moves to that order's supplier. With no orders yet, the ticked supplier's current cost is used. A sole supplier is ticked by default. Freight is excluded.";


/** The sentence under the margin figure saying where the cost came from. `names` maps a supplier id to its name. */
export function marginNote(basis: MarginBasis, priceCount: number, names: Record<string, string>): string {
  const who = (id: string | undefined, fallback: string) => (id ? names[id] : undefined) ?? fallback;
  if (basis.source === "none") return priceCount === 0 ? "Add a supplier price to see a margin." : "Tick a supplier price to see a margin.";
  if (basis.source === "order" && basis.order) return `Cost from ${basis.order.order_number}, your latest order (${who(basis.order.supplier_id, "supplier")}).`;
  if (basis.picked) return `Cost from ${who(basis.supplierId, "the supplier")}'s current price, which you chose. It stays until your next order.`;
  return `Cost from ${who(basis.supplierId, "the supplier")}'s current price. Placing an order switches this to the order's cost.`;
}

/** The small note on a supplier price card about whether margin uses it. */
export function priceHint(basis: MarginBasis, priceId: string): string {
  if (basis.locked && basis.flagId === priceId) return basis.source === "order" ? "Only supplier, and the source of the margin." : "Only supplier, so margin uses this price.";
  if (basis.flagId === priceId) return basis.source === "order" ? "Margin uses your latest order's cost from this supplier." : "Margin uses this price. Tick another supplier's price to switch.";
  return "Tick to use this price for margin until your next order.";
}

/**
 * What the prices look like once the person ticks one for margin: that price is flagged, stamped later than any order so it counts
 * as their own choice, and the others are cleared. The screen shows this at once; the saved result (which follows the same rule) replaces it.
 */
export function tickPrice(prices: PriceIn[], priceId: string, latest: LatestOrderLine | null, nowMs: number): PriceIn[] {
  const after = latest ? Math.max(nowMs, Date.parse(latest.created_at) + 1) : nowMs;
  const stamp = new Date(Number.isFinite(after) ? after : nowMs).toISOString();
  return prices.map((p) => (p.id === priceId ? { ...p, use_for_margin: true, flagged_at: stamp } : { ...p, use_for_margin: false, flagged_at: null }));
}
