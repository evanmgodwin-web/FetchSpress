/** Shapes and small helpers for the product quick view (decision 89). */
export type QuickViewData = {
  id: string; name: string; sku: string; gtin: string | null;
  category: string | null; subcategory: string | null;
  /** Every category the product is in, as "System · NES" (decision 156); category and subcategory above are the first of these. */
  categories: string[];
  msrp: number | null; currency: string; imageUrl: string | null;
  size: string | null; notes: string | null;
  stock: { cartons: number; status: string; onOrder?: { orderId: string; number: string; shipped: boolean; late?: boolean } } | null;
  prices: { supplier: string; cost: number; margin: boolean }[];
  margin: { pct: number | null; cost: number | null; source: "order" | "supplier" | "none"; orderNumber: string | null };
  orders: { id: string; number: string; date: string; status: string; supplier: string; qty: number; unitCost: number }[];
  orderCount: number;
};

const MM_LABEL: Record<string, string> = { mm: "mm", cm: "cm", in: "in" };

/** "120 × 80 × 40 cm", or null when the product has no size. */
export function sizeLabel(l: number | string | null, w: number | string | null, h: number | string | null, unit: string | null): string | null {
  const n = [l, w, h].map((x) => (x === null || x === undefined || x === "" ? null : Number(x)));
  if (n.some((x) => x === null || !Number.isFinite(x))) return null;
  return `${n.map((x) => String(x)).join(" × ")} ${MM_LABEL[unit ?? ""] ?? unit ?? ""}`.trim();
}
