// Rules for the new-order screen (decision 83). Pure functions, shared by the screen and its tests.
export type DraftLine = { productId: string; qty: string; cost: string; defaultCost: number | null; update: boolean };

/** Unit cost with at most 4 decimals, never rounded silently. */
export function parseCost(raw: string): { value?: number; error?: string } {
  const s = raw.trim();
  if (!s) return { error: "Required" };
  if (!/^\d{1,9}(\.\d{1,4})?$/.test(s)) return { error: "Use a number with up to 4 decimals" };
  return { value: Number(s) };
}
export const parseQty = (raw: string): number | null => (/^[1-9]\d{0,6}$/.test(raw.trim()) ? Number(raw.trim()) : null);

/** A product found by the new-order search, and whether the chosen supplier has an active price for it. */
export type OrderHit = { id: string; name: string; sku: string; gtin: string | null; linked: boolean; cost: number | null };

/** Products the chosen supplier already prices come first, then by name; at most `limit` are shown. */
export function rankHits(hits: OrderHit[], limit = 30): OrderHit[] {
  return [...hits].sort((a, b) => Number(b.linked) - Number(a.linked) || a.name.localeCompare(b.name)).slice(0, limit);
}

/** Lines for the products picked in one go (decision 163): each gets the supplier's catalogue price (blank when not linked); a product already on the order is skipped; the pick order is kept. */
export function addPickedLines(lines: DraftLine[], picked: OrderHit[], fmt: (n: number) => string): DraftLine[] {
  const have = new Set(lines.map((l) => l.productId));
  const add: DraftLine[] = [];
  for (const h of picked) {
    if (have.has(h.id)) continue;
    have.add(h.id);
    add.push({ productId: h.id, qty: "", cost: h.cost === null ? "" : fmt(h.cost), defaultCost: h.cost, update: h.cost === null });
  }
  return add.length ? [...lines, ...add] : lines;
}

/** What to ask about a line's cost: nothing, or whether to save the edited cost as the supplier's catalogue price. */
export function costPrompt(line: DraftLine): "none" | "change" | "link" {
  const c = parseCost(line.cost);
  if (c.value === undefined) return "none";
  if (line.defaultCost === null) return "link";
  return c.value !== line.defaultCost ? "change" : "none";
}
