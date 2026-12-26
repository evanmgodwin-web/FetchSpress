/**
 * The Orders board (decision 214): how long each order has taken and where it is likely to end, judged against how long this
 * supplier's delivered orders have really taken. Pure functions, no database.
 */
import { daysBetween, isoAdd } from "@/lib/forecast";

export type CycleSource = { supplier_id: string; order_date: string; cycle_started_on?: string | null; production_done_on?: string | null; delivered_on: string | null; status: string };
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

/** A supplier's shipping-time settings (decision 297). */
export type ShippingSettings = { id: string; default_ship_days: number | null; use_actual_shipping: boolean };
/** The days in transit an arrival estimate adds to the ship date, and where the figure came from. */
export type Transit = { days: number; basis: "actual" | "default"; orders: number };

/**
 * Each supplier's shipping time: the average from ready to ship to delivery over its delivered orders when it uses its own data
 * and has some, else its default. A supplier with neither has none, and so no estimated arrival. An order with no time between
 * the two dates says nothing about shipping (usually entered afterwards), so it is not counted.
 */
export function transitTimes(suppliers: ShippingSettings[], history: CycleSource[]): Map<string, Transit> {
  const per = new Map<string, number[]>();
  for (const o of history) {
    if (o.status !== "delivered" || !o.delivered_on || !o.production_done_on) continue;
    const n = daysBetween(o.production_done_on, o.delivered_on);
    if (n <= 0) continue;
    per.set(o.supplier_id, [...(per.get(o.supplier_id) ?? []), n]);
  }
  const out = new Map<string, Transit>();
  for (const s of suppliers) {
    const real = s.use_actual_shipping ? per.get(s.id) : undefined;
    if (real) out.set(s.id, { days: Math.round(real.reduce((a, b) => a + b, 0) / real.length), basis: "actual", orders: real.length });
    else if (s.default_ship_days !== null) out.set(s.id, { days: s.default_ship_days, basis: "default", orders: 0 });
  }
  return out;
}

export type PaceState = "not_started" | "on_track" | "over" | "done_fast" | "done_slow" | "no_basis";
export type Pace = {
  state: PaceState;
  /** Days taken so far (open orders) or in total (delivered); null while Pending. */
  elapsed: number | null;
  /** The typical total, in days, this order is judged against; null when there is nothing to compare with. */
  expected: number | null;
  basis: Typical["basis"] | "actual" | "default" | "set" | "saved" | null;
  /** How many orders the typical figure is the average of (0 for the supplier's own estimate). */
  sample: number;
  /** 0 to 100: how far through the expected time the order is (100 when it has gone over). */
  pct: number;
  /** The projected end date: start of the cycle plus the expected total. Null when unknown or already delivered. */
  projectedEnd: string | null;
  /** Estimated arrival (decision 297): the date the user set, else the ready (or estimated ship) date plus the shipping time. */
  arrival: string | null;
  /**
   * Days the estimated arrival moved because the order was ready before (negative) or after (positive) its estimated ship date
   * (decision 296). Null until there is a ready date, or when there is no worked-out arrival.
   */
  shift: number | null;
  readyOn: string | null;
  /** The arrival first estimated, before any delay: what progress is judged against (decision 298). */
  originalArrival: string | null;
  /** Days an undelivered order is past its estimated arrival. */
  overdue: number;
  /** The arrival the user typed, when the order was not ready until after it and the estimate replaced it (decision 313). */
  replaced?: string;
  /** Days past the estimated ship date for an order that is still not ready. */
  waiting: number;
  /** The supplier's own estimated production end, when entered. */
  plannedEnd: string | null;
  /** Days over (positive) or under (negative) the expected total. */
  delta: number | null;
};

type PaceOrder = { status: string; order_date: string; cycle_started_on: string | null; delivered_on: string | null; production_ends_on: string | null; production_done_on?: string | null; arrival_set_on?: string | null; arrival_typed_on?: string | null; delivered_estimate_on?: string | null; frozen_ship_on?: string | null; frozen_ship_days?: number | null };

export function orderPace(o: PaceOrder, today: string, typical: Typical | null, transit: Transit | null = null): Pace {
  const start = o.cycle_started_on ?? o.order_date;
  const base: Pace = { state: "no_basis", elapsed: null, expected: null, basis: null, sample: 0, pct: 0, projectedEnd: null, arrival: null, shift: null, readyOn: o.production_done_on ?? null, originalArrival: null, overdue: 0, waiting: 0, plannedEnd: o.production_ends_on, delta: null };
  // A delivered order with no saved estimate is compared with this supplier's real average cycle. A typical of zero days says nothing.
  const usable = typical && typical.days > 0 ? typical : null;
  let expected: number | null = usable ? usable.days : null;
  let basis: Pace["basis"] = usable ? usable.basis : null;
  let sample = usable ? usable.orders : 0;
  // An order in production or shipped has an estimated arrival: the date the user typed, else the day it was ready (or is
  // estimated to ship) plus the shipping time. A late order's arrival moves with the delay, but its progress is still judged
  // against the arrival first estimated (decision 298). With neither there is no estimate and nothing to judge against.
  let arrival: string | null = null;
  let originalArrival: string | null = null;
  let shift: number | null = null;
  let overdue = 0;
  let waiting = 0;
  let replaced: string | undefined;
  if (o.status !== "pending" && !o.delivered_on) {
    const ready = o.production_done_on ?? null;
    const ends = o.production_ends_on;
    // Not ready and past the estimated ship date: the delay runs up to today.
    const late = !ready && o.status === "in_production" && !!ends && ends < today;
    if (late) waiting = daysBetween(ends as string, today);
    const shipOn = ready ?? (late ? today : ends);
    const delay = ends && shipOn ? daysBetween(ends, shipOn) : 0;
    expected = null; basis = null; sample = 0;
    if (o.arrival_set_on) {
      // Only delay after the day the date was typed moves it; running early always does.
      const typedOn = o.arrival_typed_on ?? null;
      const known = !typedOn || !ends ? delay : ready && ready <= typedOn ? delay : Math.max(0, daysBetween(ends, typedOn));
      shift = delay - known || null;
      originalArrival = o.arrival_set_on;
      arrival = isoAdd(o.arrival_set_on, delay - known);
      basis = "set";
      // An order cannot arrive before it is ready: the estimate is then the ready date plus the shipping time (decision 313).
      if (ready && (o.arrival_set_on < ready || arrival < ready)) {
        const frozen = o.frozen_ship_on === ready && typeof o.frozen_ship_days === "number" ? o.frozen_ship_days : null;
        arrival = isoAdd(ready, frozen ?? transit?.days ?? 0);
        basis = transit?.basis ?? null; sample = transit?.orders ?? 0;
        shift = daysBetween(o.arrival_set_on, arrival) || null;
        replaced = o.arrival_set_on;
      }
    } else if (shipOn && (transit || o.frozen_ship_on === shipOn)) {
      // An estimate that had passed keeps the shipping days it had then (decision 300).
      const days = o.frozen_ship_on === shipOn && typeof o.frozen_ship_days === "number" ? o.frozen_ship_days : (transit as Transit).days;
      originalArrival = isoAdd(ends ?? shipOn, days);
      arrival = isoAdd(shipOn, days);
      basis = transit?.basis ?? "default"; sample = transit?.orders ?? 0;
      if (ends && (ready || late)) shift = delay || null;
    }
    // Past the date and not delivered: the estimate stays where it was, and the order shows as late.
    if (arrival && arrival < today) overdue = daysBetween(arrival, today);
    if (originalArrival) expected = Math.max(0, daysBetween(start, originalArrival));
  }
  // Delivered: judged against the arrival estimated while it was open, saved on delivery (decision 299).
  if (o.delivered_on && o.delivered_estimate_on) { expected = Math.max(0, daysBetween(start, o.delivered_estimate_on)); basis = "saved"; sample = 0; }
  if (o.delivered_on) {
    const taken = Math.max(0, daysBetween(start, o.delivered_on));
    const delta = expected === null ? null : taken - expected;
    return { ...base, state: expected === null ? "no_basis" : taken <= expected ? "done_fast" : "done_slow", elapsed: taken, expected, basis, sample, pct: 100, delta };
  }
  // Pending is a draft: nothing is estimated until it starts (decision 299).
  if (o.status === "pending") return { ...base, state: "not_started" };
  const elapsed = Math.max(0, daysBetween(start, today));
  if (expected === null || expected <= 0) return { ...base, state: "no_basis", elapsed, arrival, originalArrival, shift, overdue, waiting, replaced };
  return {
    ...base, state: elapsed > expected ? "over" : "on_track", elapsed, expected, basis, sample,
    pct: Math.min(100, Math.round((elapsed / expected) * 100)), projectedEnd: isoAdd(start, expected), arrival, originalArrival, shift, overdue, waiting, replaced, delta: elapsed - expected,
  };
}

const d = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const word = (p: Pace) => (p.basis === "actual" || p.basis === "default" || p.basis === "set" || p.basis === "saved" ? "estimated" : "typical");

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
    : p.basis === "actual" ? `Ship date plus this supplier's average shipping time over ${p.sample} delivered order${p.sample === 1 ? "" : "s"}`
      : p.basis === "default" ? "Ship date plus this supplier's default shipping time"
        : p.basis === "set" ? "Measured against the arrival date you set"
          : p.basis === "saved" ? "Measured against the arrival estimated before it was delivered" : "";

export type ArrivalShift = { days: number; label: string; tip: string };

/**
 * "2 days early" beside an estimated arrival, with the reason (decisions 296 and 298). Once the estimate itself has passed, it
 * says how many days past it the order is. Null when the estimate has not moved or passed.
 */
export function arrivalShift(p: Pace, estimatedShip: string | null, fmt: (iso: string) => string): ArrivalShift | null {
  const moved = p.shift ?? 0;
  const days = p.overdue || moved;
  if (!days || !p.arrival || !p.originalArrival) return null;
  const n = Math.abs(days);
  const why: string[] = [];
  if (p.overdue) why.push(`Not delivered yet, ${d(p.overdue)} past the estimated arrival of ${fmt(p.arrival)}.`);
  if (p.replaced && p.readyOn) why.push(`Ready to ship ${fmt(p.readyOn)}, too late for the arrival of ${fmt(p.replaced)} you entered.`);
  else if (moved && estimatedShip) {
    if (p.readyOn) why.push(`Ready to ship ${fmt(p.readyOn)}, ${moved < 0 ? "before" : "after"} the estimated ship date of ${fmt(estimatedShip)}.`);
    else why.push(`Not ready yet, ${d(p.waiting || Math.abs(moved))} past the estimated ship date of ${fmt(estimatedShip)}.`);
  }
  if (moved) why.push(`Estimated arrival moved from ${fmt(p.originalArrival)} to ${fmt(p.arrival)}.`);
  return { days, label: `${d(n)} ${days < 0 ? "early" : "late"}`, tip: why.join(" ") };
}

/**
 * When the product balance is due (decision 298): the day the order was ready; until then the estimated ship date, or today once
 * that has passed. Matches the projected_payments view.
 */
export function balanceDueOn(o: { status: string; production_ends_on: string | null; production_done_on?: string | null; delivered_on?: string | null }, today: string): string | null {
  if (o.production_done_on) return o.production_done_on;
  if (o.status === "in_production") return o.production_ends_on && o.production_ends_on < today ? today : o.production_ends_on;
  if (o.status === "delivered") return o.delivered_on ?? o.production_ends_on;
  return o.production_ends_on;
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
