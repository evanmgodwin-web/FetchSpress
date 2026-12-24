import type { Pace } from "@/lib/orderBoard";

/**
 * What an order card says about time (decision 242): a small label over one date (the estimate, or the delivery), a progress line against
 * the supplier's typical cycle, and two words under it. Pure, so the Cards view and the Board use the same words.
 */
export type OrderTimeline = {
  /** "Est. completion", "Est. arrival", "Delivered", "Not started", "Canceled". */
  label: string;
  /** The date under the label (ISO), or null when there is none. */
  date: string | null;
  /** 0 to 100: how full the line is. */
  pct: number;
  /** Where the typical end falls on the line (0 to 100); null for no marker. */
  marker: number | null;
  tone: "open" | "over" | "done" | "none";
  left: string;
  right: string;
};

const d = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function orderTimeline(status: string, p: Pace, deliveredOn: string | null): OrderTimeline {
  if (status === "canceled") return { label: "Canceled", date: null, pct: 0, marker: null, tone: "none", left: "", right: "" };
  if (status === "delivered" || deliveredOn) {
    const taken = p.elapsed;
    return {
      label: "Delivered", date: deliveredOn, pct: 100, tone: "done",
      marker: p.expected && taken ? Math.min(100, Math.round((p.expected / Math.max(taken, 1)) * 100)) : null,
      left: taken !== null ? d(taken) : "", right: p.expected ? `typical ${p.expected}` : "",
    };
  }
  if (status === "pending" || p.state === "not_started") return { label: "Not started", date: null, pct: 0, marker: null, tone: "none", left: "Waiting to start", right: "" };
  const shipped = status === "shipped";
  const date = shipped ? (p.projectedEnd ?? p.plannedEnd) : (p.plannedEnd ?? p.projectedEnd);
  const e = p.elapsed ?? 0;
  const over = p.state === "over" && p.expected !== null;
  return {
    label: shipped ? "Est. arrival" : "Est. completion", date,
    pct: p.expected ? Math.max(2, p.pct) : 0, marker: p.expected ? 100 : null, tone: over ? "over" : p.expected ? "open" : "none",
    left: `${d(e)} in`,
    right: p.expected === null ? "" : over ? `${d(e - p.expected)} over typical` : `${d(p.expected - e)} left`,
  };
}

/**
 * "Est. delivery" sort (decisions 282 and 283): open orders by the "days left" their card shows (fewest or most first; an order over
 * its typical time counts below zero), those without a count after them; delivered orders always follow, most recently received first; canceled orders come last.
 */
export function sortByEstimate<T extends { status: string; delivered_on: string | null; order_number: string }>(orders: T[], daysLeft: (o: T) => number | null, dir: "asc" | "desc"): T[] {
  const group = (o: T) => (o.status === "canceled" ? 2 : o.status === "delivered" ? 1 : 0);
  const way = dir === "asc" ? 1 : -1;
  const open = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : (a - b) * way);
  return [...orders].sort((a, b) =>
    group(a) - group(b)
    || (group(a) === 0 ? open(daysLeft(a), daysLeft(b)) : group(a) === 1 ? (b.delivered_on ?? "").localeCompare(a.delivered_on ?? "") : 0)
    || b.order_number.localeCompare(a.order_number));
}

/** The number behind a card's "days left" (below zero when over the typical time); null when the card shows none. */
export const daysLeft = (p: Pace): number | null => (p.expected === null || p.elapsed === null ? null : p.expected - p.elapsed);
