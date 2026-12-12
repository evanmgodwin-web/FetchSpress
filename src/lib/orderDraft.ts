// Rules for the new-order screen (decision 83). Pure functions, shared by the screen and its tests.
export type DraftProduct = { id: string; name: string; sku: string; gtin: string | null };
export type DraftLink = { supplier_id: string; product_id: string; cost: number };
export type DraftLine = { productId: string; qty: string; cost: string; defaultCost: number | null; update: boolean };

/** Unit cost with at most 4 decimals, never rounded silently. */
export function parseCost(raw: string): { value?: number; error?: string } {
  const s = raw.trim();
  if (!s) return { error: "Required" };
  if (!/^\d{1,9}(\.\d{1,4})?$/.test(s)) return { error: "Use a number with up to 4 decimals" };
  return { value: Number(s) };
}
export const parseQty = (raw: string): number | null => (/^[1-9]\d{0,6}$/.test(raw.trim()) ? Number(raw.trim()) : null);

export type Hit = { product: DraftProduct; linked: boolean; cost: number | null; taken: boolean };

/** Catalogue search by name, SKU or GTIN. Products already priced by this supplier come first. */
export function searchCatalogue(products: DraftProduct[], links: DraftLink[], supplierId: string, query: string, takenIds: Set<string>, limit = 30): Hit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const cost = new Map<string, number>(links.filter((l) => l.supplier_id === supplierId).map((l): [string, number] => [l.product_id, l.cost]));
  return products
    .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.gtin ?? "").includes(q))
    .map((product) => ({ product, linked: cost.has(product.id), cost: cost.get(product.id) ?? null, taken: takenIds.has(product.id) }))
    .sort((a, b) => Number(b.linked) - Number(a.linked) || a.product.name.localeCompare(b.product.name))
    .slice(0, limit);
}

/** What to ask about a line's cost: nothing, or whether to save the edited cost as the supplier's catalogue price. */
export function costPrompt(line: DraftLine): "none" | "change" | "link" {
  const c = parseCost(line.cost);
  if (c.value === undefined) return "none";
  if (line.defaultCost === null) return "link";
  return c.value !== line.defaultCost ? "change" : "none";
}
