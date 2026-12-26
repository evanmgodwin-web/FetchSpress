// Turns Shopify orders into the sale rows kept per channel (decision 326). Pure: no database, no network.
// The counting rules: paid orders only; revenue is the product price after discounts, without tax or shipping; refunds and
// cancellations come off the original sale (so off its month); gift card sales are left out; money given back with no item
// returned comes off revenue but not off items sold; the store's own clock decides the day. No buyer details are asked for.

export const ORDERS_PAGE = 10, LINES_PER_ORDER = 30;

export const ORDERS_QUERY = `query Orders($first: Int!, $after: String, $query: String) {
  shop { ianaTimezone }
  orders(first: $first, after: $after, query: $query, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt cancelledAt test taxesIncluded displayFinancialStatus
      totalRefundedSet { shopMoney { amount } }
      totalRefundedShippingSet { shopMoney { amount } }
      refunds { refundLineItems(first: 10) { nodes { quantity lineItem { id } subtotalSet { shopMoney { amount } } totalTaxSet { shopMoney { amount } } } } }
      lineItems(first: ${LINES_PER_ORDER}) {
        pageInfo { hasNextPage }
        nodes {
          id title variantTitle sku isGiftCard quantity currentQuantity
          variant { id }
          discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount currencyCode } }
          taxLines { priceSet { shopMoney { amount } } }
        }
      }
    }
  }
}`;

type Money = { shopMoney?: { amount?: string | null; currencyCode?: string | null } | null } | null;
export type GqlOrder = {
  id: string; name?: string | null; createdAt: string; cancelledAt?: string | null; test?: boolean; taxesIncluded?: boolean;
  displayFinancialStatus?: string | null; totalRefundedSet?: Money; totalRefundedShippingSet?: Money;
  refunds?: { refundLineItems?: { nodes?: { quantity?: number; lineItem?: { id?: string } | null; subtotalSet?: Money; totalTaxSet?: Money }[] } | null }[] | null;
  lineItems?: { pageInfo?: { hasNextPage?: boolean }; nodes?: {
    id: string; title?: string | null; variantTitle?: string | null; sku?: string | null; isGiftCard?: boolean; quantity: number; currentQuantity: number;
    variant?: { id?: string } | null; discountedUnitPriceAfterAllDiscountsSet?: Money; taxLines?: { priceSet?: Money }[] | null }[] } | null;
};

export type ShopifySaleRow = { line_id: string; order_ref: string; sold_on: string; quantity: number; revenue: number; currency: string; listing_id: string; variation: string; title: string; sku: string };

const cents = (m: Money | undefined) => Math.round(Number(m?.shopMoney?.amount ?? 0) * 100) || 0;
const COUNTED = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"];

export function dayIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export function saleRows(orders: GqlOrder[], timeZone: string): ShopifySaleRow[] {
  const out: ShopifySaleRow[] = [];
  for (const o of orders) {
    const canceled = !!o.cancelledAt;
    // An order not yet paid is left for later: paying it changes it, and the next check reads it again.
    if (o.test || (!canceled && !COUNTED.includes(o.displayFinancialStatus ?? ""))) continue;
    const refunded = (o.refunds ?? []).flatMap((r) => r.refundLineItems?.nodes ?? []);
    let itemRefunds = 0; // money already accounted for by items that no longer count
    for (const r of refunded) itemRefunds += cents(r.subtotalSet) + (o.taxesIncluded ? 0 : cents(r.totalTaxSet));
    const rows: (ShopifySaleRow & { net: number })[] = [];
    for (const l of o.lineItems?.nodes ?? []) {
      const each = cents(l.discountedUnitPriceAfterAllDiscountsSet);
      const tax = (l.taxLines ?? []).reduce((t, x) => t + cents(x.priceSet), 0);
      const taxEach = l.quantity > 0 ? tax / l.quantity : 0;
      // Units taken off by an order edit (not by a refund) may have been paid back too: that money is not an extra refund.
      const refundedUnits = refunded.filter((r) => r.lineItem?.id === l.id).reduce((t, r) => t + (r.quantity ?? 0), 0);
      const removed = Math.max(0, l.quantity - l.currentQuantity - refundedUnits);
      itemRefunds += Math.round(removed * (each + (o.taxesIncluded ? 0 : taxEach)));
      if (l.isGiftCard) continue;
      const quantity = canceled ? 0 : Math.max(0, l.currentQuantity);
      const net = Math.max(0, Math.round(quantity * (each - (o.taxesIncluded ? taxEach : 0))));
      const title = [l.title, l.variantTitle].map((x) => (x ?? "").trim()).filter((x) => x && x.toLowerCase() !== "default title").join(" – ");
      rows.push({
        line_id: l.id, order_ref: o.name ?? o.id, sold_on: dayIn(o.createdAt, timeZone), quantity, revenue: 0, net,
        currency: l.discountedUnitPriceAfterAllDiscountsSet?.shopMoney?.currencyCode ?? "USD",
        listing_id: l.variant?.id ?? `title:${title}`, variation: "", title, sku: (l.sku ?? "").trim(),
      });
    }
    // Money given back with nothing returned is shared across the order's lines, by their value.
    const extra = canceled ? 0 : Math.max(0, cents(o.totalRefundedSet) - cents(o.totalRefundedShippingSet) - itemRefunds);
    const total = rows.reduce((t, r) => t + r.net, 0);
    let left = Math.min(extra, total);
    const share = rows.map((r) => (total > 0 ? Math.floor((Math.min(extra, total) * r.net) / total) : 0));
    left -= share.reduce((t, x) => t + x, 0);
    for (let i = 0; i < rows.length && left > 0; i++) if (rows[i].net > share[i]) { share[i]++; left--; }
    rows.forEach(({ net, ...r }, i) => out.push({ ...r, revenue: (net - share[i]) / 100 }));
  }
  return out;
}

/** Variants in the store that the catalogue neither has (by link or SKU) nor was told to ignore, grouped by product. */
export type NewProduct = { id: string; title: string; image: string; variants: { id: string; sku: string; price: string }[] };
export function newProducts(
  feed: { shopifyId?: string; title: string; image: string; status: string; variants: { shopifyId?: string; sku: string; price: string }[] }[],
  linked: Set<string>, skus: Set<string>, ignored: Set<string>,
): NewProduct[] {
  const out: NewProduct[] = [];
  for (const p of feed) {
    if (p.status !== "active") continue;
    const variants = p.variants.filter((v) => v.shopifyId && !linked.has(v.shopifyId) && !ignored.has(v.shopifyId) && !(v.sku && skus.has(v.sku.toLowerCase())))
      .map((v) => ({ id: v.shopifyId as string, sku: v.sku, price: v.price }));
    if (variants.length) out.push({ id: p.shopifyId ?? p.title, title: p.title, image: p.image, variants });
  }
  return out;
}
