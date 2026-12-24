import { MON_NAMES, fmtShort, ms } from "@/lib/forecast";
import type { Bucket } from "@/lib/forecast";

const DAY = 864e5;
export const TREND_RANGES: [string, string][] = [["30d", "Last 30 days"], ["90d", "Last 90 days"], ["12m", "Last 12 months"], ["ytd", "Year to date"], ["all", "All time"]];

export type TrendRow = { date: string; qty: number; unit_cost: number; freight_per_unit: number; label: string };

/** Start and end (ms) of a trend range; the end stretches to include the latest order if it is later than today. */
export function trendWindow(rows: { date: string }[], today: string, range: string): { s: number; e: number } {
  const T0 = ms(today);
  let s: number;
  if (range === "30d") s = T0 - 29 * DAY;
  else if (range === "90d") s = T0 - 89 * DAY;
  else if (range === "12m") { const d = new Date(T0); s = Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()) + DAY; }
  else if (range === "ytd") s = Date.UTC(new Date(T0).getUTCFullYear(), 0, 1);
  else s = rows.length ? Math.min(T0, ...rows.map((r) => ms(r.date))) : T0 - 29 * DAY;
  const e = Math.max(T0, ...rows.map((r) => ms(r.date)).filter((t) => t >= s));
  return { s, e };
}

/** Sums one figure per day, week or month, whichever fits the window. */
export function sumBuckets(rows: { date: string; value: number; label: string }[], s: number, e: number, show: (n: number) => string): Bucket[] {
  const span = (e - s) / DAY + 1;
  const bk: { a: number; b: number; l: string }[] = [];
  if (span <= 31) for (let t = s; t <= e; t += DAY) bk.push({ a: t, b: t + DAY, l: fmtShort(t) });
  else if (span <= 120) for (let t = s; t <= e; t += 7 * DAY) bk.push({ a: t, b: Math.min(t + 7 * DAY, e + DAY), l: fmtShort(t) });
  else {
    const d = new Date(s);
    let y = d.getUTCFullYear(); let m = d.getUTCMonth();
    while (Date.UTC(y, m, 1) <= e) {
      bk.push({ a: Math.max(Date.UTC(y, m, 1), s), b: Date.UTC(y, m + 1, 1), l: MON_NAMES[m] + (m === 0 || !bk.length ? ` ${y}` : "") });
      if (++m > 11) { m = 0; y++; }
    }
  }
  return bk.map((k) => {
    const inB = rows.filter((r) => { const t = ms(r.date); return t >= k.a && t < k.b; });
    const value = Math.round(inB.reduce((n, r) => n + r.value, 0) * 100) / 100; // money is summed to the cent
    return { label: k.l, value, tip: `${k.l}: ${show(value)}${inB.length ? " · " + inB.map((r) => r.label).join(", ") : ""}` };
  });
}

/** Units purchased over the window. */
export function unitBuckets(rows: { date: string; qty: number; label: string }[], s: number, e: number): Bucket[] {
  return sumBuckets(rows.map((r) => ({ date: r.date, label: r.label, value: r.qty })), s, e, (n) => `${n.toLocaleString("en-US")} units`);
}
