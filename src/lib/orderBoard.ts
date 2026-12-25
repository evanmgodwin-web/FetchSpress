/**
 * The Orders board (decision 214): how long each order has taken and where it is likely to end, judged against how long this
 * supplier's delivered orders have really taken. Pure functions, no database.
 */
import { daysBetween, isoAdd } from "@/lib/forecast";

export type CycleSource = { supplier_id: string; order_date: string; cycle_started_on?: string | null; delivered_on: string | null; status: string };
export type Typical = { days: number; orders: number; basis: "supplier" | "workspace" };

/** The average cycle of delivered orders per supplier, and across the whole workspace for suppliers with no delivered order yet. */
export function typicalCycles(history: CycleSource[]): { bySupplier: Map<string, Typical>; workspace: Typical | null } {
  const per = new Map<string, number[]>();
  const all: number[] = [];
  for (const o of history) {
    if (o.status !== "delivered" || !o.delivered_on) continue;
    const d = daysBetween(o.cycle_started_on ?? o.order_date, o.delivered_on);
    if (d < 0) continue;
    all.push(d);
    per.set(o.supplier_id, [...(per.get(o.supplier_id) ?? []), d]);
  }
  const avg = (a: number[]) => Math.round(a.reduce((n, x) => n + x, 0) / a.length);
  const bySupplier = new Map<string, Typical>();
  for (const [id, a] of per) bySupplier.set(id, { days: avg(a), orders: a.length, basis: "supplier" });
  return { bySupplier, workspace: all.length ? { days: avg(all), orders: all.length, basis: "workspace" } : null };
}

export type PaceState = "not_started" | "on_track" | "over" | "done_fast" | "done_slow" | "no_basis";
export type Pace = {
  state: PaceState;
  /** Days taken so far (open orders) or in total (delivered); null while Pending. */
  elapsed: number | null;
  /** The typical total, in days, this order is judged against; null when there is nothing to compare with. */
  expected: number | null;
  basis: Typical["basis"] | "planned" | "ship" | "set" | "ready" | null;
  /** How many orders the typical figure is the average of (0 for the supplier's own estimate). */
  sample: number;
  /** 0 to 100: how far through the expected time the order is (100 when it has gone over). */
  pct: number;
  /** The projected end date: start of the cycle plus the expected total. Null when unknown or already delivered. */
  projectedEnd: string | null;
  /** Estimated arrival (decision 287): the date the user set, else start plus the typical time, never before the ship date. */
  arrival: string | null;
  /**
   * Days the estimated arrival moved because the order was ready before (negative) or after (positive) its estimated ship date
   * (decision 296). Null until there is a ready date, or when the arrival does not come from the typical time.
   */
  shift: number | null;
  readyOn: string | null;
  /** The supplier's own estimated production end, when entered. */
  plannedEnd: string | null;
  /** Days over (positive) or under (negative) the expected total. */
  delta: number | null;
};

type PaceOrder = { status: string; order_date: string; cycle_started_on: string | null; delivered_on: string | null; production_ends_on: string | null; production_done_on?: string | null; arrival_set_on?: string | null };

export function orderPace(o: PaceOrder, today: string, typical: Typical | null): Pace {
  const start = o.cycle_started_on ?? o.order_date;
  const base: Pace = { state: "no_basis", elapsed: null, expected: null, basis: null, sample: 0, pct: 0, projectedEnd: null, arrival: null, shift: null, readyOn: o.production_done_on ?? null, plannedEnd: o.production_ends_on, delta: null };
  // The comparison: this supplier's real average, else the workspace's, else the supplier's own estimate (start to production end).
  // A typical of zero days (orders delivered the day they were made) says nothing, so it is ignored.
  const usable = typical && typical.days > 0 ? typical : null;
  let expected: number | null = usable ? usable.days : null;
  let basis: Pace["basis"] = usable ? usable.basis : null;
  let sample = usable ? usable.orders : 0;
  if (expected === null && o.production_ends_on) {
    const planned = daysBetween(start, o.production_ends_on);
    if (planned > 0) { expected = planned; basis = "planned"; sample = 0; }
  }
  // The arrival estimate: the date the user set; else start plus the typical time, moved by as many days as the order was ready
  // early or late against its estimated ship date (decision 296). With no ready date yet it is only pushed back, never past due to ship.
  let arrival: string | null = null;
  let shift: number | null = null;
  if (o.status !== "pending" && !o.delivered_on) {
    const ready = o.production_done_on ?? null;
    const shipOn = ready ?? o.production_ends_on;
    if (o.arrival_set_on) { arrival = o.arrival_set_on; basis = "set"; }
    else if (usable) {
      arrival = isoAdd(start, usable.days);
      if (ready && o.production_ends_on) {
        shift = daysBetween(o.production_ends_on, ready);
        if (shift !== 0) { arrival = isoAdd(arrival, shift); basis = "ready"; }
      }
      if (shipOn && shipOn > arrival) { arrival = shipOn; basis = "ship"; } // it cannot arrive before it is ready
    }
    if (basis === "set" || basis === "ship" || basis === "ready") { expected = Math.max(0, daysBetween(start, arrival as string)); sample = 0; }
  }
  if (o.delivered_on) {
    const taken = Math.max(0, daysBetween(start, o.delivered_on));
    const delta = expected === null ? null : taken - expected;
    return { ...base, state: expected === null ? "no_basis" : taken <= expected ? "done_fast" : "done_slow", elapsed: taken, expected, basis, sample, pct: 100, delta };
  }
  if (o.status === "pending") return { ...base, state: "not_started", expected, basis, sample };
  const elapsed = Math.max(0, daysBetween(start, today));
  if (expected === null || expected <= 0) return { ...base, state: "no_basis", elapsed, arrival, shift };
  return {
    ...base, state: elapsed > expected ? "over" : "on_track", elapsed, expected, basis, sample,
    pct: Math.min(100, Math.round((elapsed / expected) * 100)), projectedEnd: isoAdd(start, expected), arrival, shift, delta: elapsed - expected,
  };
}

const d = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const word = (p: Pace) => (p.basis === "planned" || p.basis === "ship" || p.basis === "set" || p.basis === "ready" ? "estimated" : "typical");

/** The one line under the bar: what the pace means in words. */
export function paceLine(p: Pace): string {
  switch (p.state) {
    case "not_started": return "Cycle starts when production starts";
    case "no_basis": return p.elapsed === null ? "No delivered orders yet to compare with" : `Day ${p.elapsed} · nothing to compare with yet`;
    case "on_track": return `${d((p.expected as number) - (p.elapsed as number))} left of the ${word(p)} ${p.expected}`;
    case "over": return `${d(p.delta as number)} over the ${word(p)} ${p.expected}`;
    case "done_fast": return (p.delta as number) === 0 ? `Right on the ${word(p)} ${p.expected} days` : `${d(-(p.delta as number))} faster than the ${word(p)} ${p.expected}`;
    case "done_slow": return `${d(p.delta as number)} slower than the ${word(p)} ${p.expected}`;
  }
}

export const basisNote = (p: Pace): string =>
  p.basis === "supplier" ? `Typical = this supplier's average over ${p.sample} delivered order${p.sample === 1 ? "" : "s"}`
    : p.basis === "workspace" ? `No delivered orders from this supplier yet, so the average of all ${p.sample} delivered orders is used`
      : p.basis === "planned" ? "No delivered orders yet, so the supplier's own estimate is used"
        : p.basis === "ship" ? "This order ships later than the typical time, so its ship date is used"
          : p.basis === "set" ? "Measured against the arrival date you set" : p.basis === "ready" ? "Typical time, moved by how early or late the order was ready" : "";

export type ArrivalShift = { days: number; label: string; tip: string };

/** "2 days early" beside an estimated arrival, with the reason (decision 296). Null when the estimate has not moved. */
export function arrivalShift(p: Pace, estimatedShip: string | null, fmt: (iso: string) => string): ArrivalShift | null {
  if (!p.shift || !p.readyOn || !estimatedShip || p.basis === "set") return null;
  const n = Math.abs(p.shift);
  const early = p.shift < 0;
  return {
    days: p.shift,
    label: `${d(n)} ${early ? "early" : "late"}`,
    tip: `Ready to ship ${fmt(p.readyOn)}, ${d(n)} ${early ? "before" : "after"} the estimated ship date of ${fmt(estimatedShip)}, so estimated arrival is ${d(n)} ${early ? "earlier" : "later"}.`,
  };
}

/** The order cards in a column, most in need of a look first. */
export function sortForColumn<T extends { pace: Pace; orderDate: string; deliveredOn: string | null }>(status: string, list: T[]): T[] {
  const a = [...list];
  if (status === "delivered") return a.sort((x, y) => (y.deliveredOn ?? "").localeCompare(x.deliveredOn ?? ""));
  if (status === "pending") return a.sort((x, y) => x.orderDate.localeCompare(y.orderDate));
  // Open orders: those running over first (the most over first), then by how far along they are.
  return a.sort((x, y) => {
    const ox = x.pace.state === "over" ? 1 : 0, oy = y.pace.state === "over" ? 1 : 0;
    if (ox !== oy) return oy - ox;
    if (ox && oy) return (y.pace.delta ?? 0) - (x.pace.delta ?? 0);
    return y.pace.pct - x.pace.pct || x.orderDate.localeCompare(y.orderDate);
  });
}
