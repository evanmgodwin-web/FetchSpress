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
