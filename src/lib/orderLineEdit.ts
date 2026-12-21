// Rules for editing an order's lines on the order page (decision 116). Pure functions, shared by the screen, the server action and the tests.
export type LineEdit = { id: string; qty: string; cost: string; /** Also keep this cost as the supplier's catalogue price. */ update?: boolean };
export type NewLine = { key: string; productId: string; qty: string; cost: string; update?: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QTY_MSG = "Quantity must be a whole number of 1 or more.";
const COST_MSG = "Unit cost must be a positive amount with at most 4 decimal places.";

export const validQty = (raw: string): boolean => /^[1-9]\d{0,6}$/.test(raw.trim());
export const validCost = (raw: string): boolean => /^\d{1,9}(\.\d{1,4})?$/.test(raw.trim());

/** True when the value on screen is different from the value the order has. Compared as numbers, so 1.290 is the same as 1.29. */
export function isEdited(original: string, now: string): boolean {
  const a = Number(original.trim()), b = Number(now.trim());
  if (now.trim() === "" || !Number.isFinite(b) || !Number.isFinite(a)) return original.trim() !== now.trim();
  return a !== b;
}

/**
 * Every problem in the edited lines and the new rows at once, keyed by field: `qty:<id or row key>`, `cost:<...>`, `product:<row key>`.
 * An edited line must keep a quantity and a cost; a new row needs a product and a quantity, and a blank cost means "use the supplier's price".
 */
export function checkLineRows(edits: LineEdit[], adds: NewLine[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of edits) {
    if (!validQty(e.qty)) out[`qty:${e.id}`] = QTY_MSG;
    if (e.cost.trim() === "") out[`cost:${e.id}`] = "Enter the unit cost.";
    else if (!validCost(e.cost)) out[`cost:${e.id}`] = COST_MSG;
  }
  const seen = new Set<string>();
  for (const a of adds) {
    if (!UUID.test(a.productId)) out[`product:${a.key}`] = "Choose a product to add.";
    else if (seen.has(a.productId)) out[`product:${a.key}`] = "That product is already in another new row.";
    else seen.add(a.productId);
    if (!validQty(a.qty)) out[`qty:${a.key}`] = QTY_MSG;
    if (a.cost.trim() !== "" && !validCost(a.cost)) out[`cost:${a.key}`] = COST_MSG;
  }
  return out;
}
