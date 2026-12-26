/** Order money rules (requirements: Financial rules). All arithmetic is done in whole cents. */
export type LineIn = { quantity: number; unit_cost: number | string };
export type FreightIn = { amount: number | string };
export type PaymentIn = { type: string; amount: number | string; voided_at?: string | null };

export type OrderTotals = {
  sub: number;
  charge: number;
  basis: "entered" | "inferred" | "unrecorded";
  grand: number;
  paid: number;
  net: number; // negative means a credit
  discrepancy: number; // shipping paid beyond the entered freight
};

const cents = (n: number | string): number => Math.round(Number(n) * 100);

/** quantity x unit cost, rounded to the cent per line (unit costs carry 4 decimals), then summed. */
export function subtotalCents(lines: LineIn[]): number {
  return lines.reduce((n, l) => n + Math.round((l.quantity * Math.round(Number(l.unit_cost) * 10000)) / 100), 0);
}

export function orderTotals(lines: LineIn[], freight: FreightIn[], payments: PaymentIn[]): OrderTotals {
  const active = payments.filter((p) => !p.voided_at);
  const sub = subtotalCents(lines);
  const entered = freight.reduce((n, f) => n + cents(f.amount), 0);
  const shipPaid = active.filter((p) => p.type === "shipping").reduce((n, p) => n + cents(p.amount), 0);
  const paid = active.reduce((n, p) => n + cents(p.amount), 0);
  // Entered freight charges replace the inferred amount; with none entered, active shipping payments stand in for it.
  let charge = 0;
  let basis: OrderTotals["basis"] = "unrecorded";
  if (freight.length > 0) { charge = entered; basis = "entered"; }
  else if (shipPaid > 0) { charge = shipPaid; basis = "inferred"; }
  const grand = sub + charge;
  return {
    sub: sub / 100, charge: charge / 100, basis, grand: grand / 100, paid: paid / 100, net: (grand - paid) / 100,
    discrepancy: freight.length > 0 && shipPaid > entered ? (shipPaid - entered) / 100 : 0,
  };
}

/**
 * What can still be paid on each side of an order (decision 317): Deposit and Balance payments count only against the products,
 * Shipping/Freight payments only against the entered freight charges. Never below zero.
 */
export function stillOwed(lines: LineIn[], freight: FreightIn[], payments: PaymentIn[]): { product: number; freight: number } {
  const active = payments.filter((p) => !p.voided_at);
  const paid = (shipping: boolean) => active.filter((p) => (p.type === "shipping") === shipping).reduce((n, p) => n + cents(p.amount), 0);
  return {
    product: Math.max(0, subtotalCents(lines) - paid(false)) / 100,
    freight: Math.max(0, freight.reduce((n, f) => n + cents(f.amount), 0) - paid(true)) / 100,
  };
}

export type RevenueLine = LineIn & { msrp: number | string | null };
export type OrderRevenue = {
  revenue: number;      // sum of quantity x MSRP over the lines whose product has an MSRP
  cost: number;         // product cost of those same lines
  shipping: number;     // shipping charge, 0 until it is known
  shippingKnown: boolean;
  net: number;          // revenue - cost - shipping
  marginPct: number | null; // net as a percent of revenue; null when there is no revenue
  priced: number;       // lines counted
  missing: number;      // lines left out because the product has no MSRP
};

/**
 * Projected revenue of an order (decision 165): quantity x the product's current MSRP, and net revenue = revenue - cost - shipping.
 * A line whose product has no MSRP is left out of revenue AND cost, so the net is never skewed by an unpriced line. Shipping counts
 * once it is known (entered or inferred); until then the net is shown before shipping. Whole cents throughout.
 */
export function orderRevenue(lines: RevenueLine[], shippingCharge: number, basis: OrderTotals["basis"]): OrderRevenue {
  const priced = lines.filter((l) => l.msrp !== null && l.msrp !== undefined && l.msrp !== "" && Number.isFinite(Number(l.msrp)));
  const revenue = priced.reduce((n, l) => n + l.quantity * cents(l.msrp as number | string), 0);
  const cost = subtotalCents(priced);
  const shippingKnown = basis !== "unrecorded";
  const ship = shippingKnown ? cents(shippingCharge) : 0;
  const net = revenue - cost - ship;
  return {
    revenue: revenue / 100, cost: cost / 100, shipping: ship / 100, shippingKnown, net: net / 100,
    marginPct: revenue > 0 ? (net / revenue) * 100 : null, priced: priced.length, missing: lines.length - priced.length,
  };
}
