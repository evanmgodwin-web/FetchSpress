/** Date helpers and bucketing for the Finances forecast. Dates are YYYY-MM-DD strings; weekends are skipped, holidays are not modeled. */
export const SOON_DAYS = 5;
const DAY = 864e5;
export const MON_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const ms = (iso: string): number => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const isoOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const isoAdd = (iso: string, n: number): string => isoOf(ms(iso) + n * DAY);
export const daysBetween = (a: string, b: string): number => Math.round((ms(b) - ms(a)) / DAY);
const dow = (iso: string): number => { const d = new Date(ms(iso)).getUTCDay(); return d === 0 ? 7 : d; };
export function bizDaysUntil(from: string, to: string): number {
  let x = from; let n = 0;
  while (x < to) { x = isoAdd(x, 1); if (dow(x) < 6) n++; }
  return n;
}
/** The date n business days after `from` (weekends skipped, holidays not modeled; day 1 is the first business day after the start). */
export function addBizDays(from: string, n: number): string {
  let x = from; let i = 0;
  while (i < n) { x = isoAdd(x, 1); if (dow(x) < 6) i++; }
  return x;
}
export const todayIn = (tz: string): string => new Date().toLocaleDateString("en-CA", { timeZone: tz });
export const fmtShort = (t: number): string => `${MON_NAMES[new Date(t).getUTCMonth()]} ${new Date(t).getUTCDate()}`;

export type Ready = { end: string; state: "done" | "overdue" | "soon" | "ok" | "ready"; left: number; late: number };
/** Pending and In production orders signal when their estimated ship date is near or past. */
export function readyInfo(status: string, end: string | null, today: string, doneOn: string | null = null): Ready | null {
  if (!end || status === "pending") return null; // a Pending order has no estimated completion yet (decision 178)
  // Finished but not yet shipped (decision 299): it is ready, not late.
  if (doneOn && status === "in_production") return { end: doneOn, state: "ready", left: 0, late: 0 };
  if (status !== "pending" && status !== "in_production") return { end, state: "done", left: 0, late: 0 };
  if (end < today) return { end, state: "overdue", left: 0, late: daysBetween(end, today) }; // lateness is counted in calendar days (decision 303)
  const left = bizDaysUntil(today, end);
  return { end, state: left <= SOON_DAYS ? "soon" : "ok", left, late: 0 };
}
export function readyText(r: Ready): string {
  if (r.state === "ready") return "Ready to ship";
  if (r.state === "overdue") return `Past estimated ship date by ${r.late} day${r.late === 1 ? "" : "s"}`;
  return r.left === 0 ? "Ships today" : `Ships in ${r.left} business day${r.left === 1 ? "" : "s"}`;
}

export type Projected = { order_id: string; order_number: string; supplier_id: string; due_on: string; balance_due: number | string };
export type Due = Projected & { due: number; days: number };
export function rollup(rows: Projected[], today: string) {
  const list: Due[] = rows
    .map((r) => ({ ...r, due: Number(r.balance_due), days: daysBetween(today, r.due_on) }))
    .sort((a, b) => a.due_on.localeCompare(b.due_on) || a.order_number.localeCompare(b.order_number));
  const sum = (a: Due[]) => a.reduce((n, x) => n + Math.round(x.due * 100), 0) / 100;
  const past = list.filter((x) => x.due_on < today);
  const n30 = list.filter((x) => x.due_on >= today && x.days <= 30);
  const later = list.filter((x) => x.days > 30);
  return { list, past, n30, later, sumPast: sum(past), sum30: sum(n30), sumLater: sum(later) };
}

export type Bucket = { label: string; value: number; late?: boolean; /** The unpaid part of value, drawn striped at the top of the bar (decision 278). */ open?: number; tip: string };
const monthLabel = (t: number, first: boolean): string => {
  const d = new Date(t);
  return MON_NAMES[d.getUTCMonth()] + (d.getUTCMonth() === 0 || first ? ` ${d.getUTCFullYear()}` : "");
};
type Item = { date: string; amount: number; what: string };

/** Future buckets from today through `span` days; past-due items form a leading "Past due" bucket. */
export function forecastBuckets(list: Due[], today: string, span: number, group: "week" | "month", money: (n: number) => string) {
  const T0 = ms(today);
  const item = (x: Due): Item => ({ date: x.due_on, amount: x.due, what: `${x.order_number} ${money(x.due)} due ${x.due_on}` });
  const mk = (label: string, rows: Item[], late?: boolean): Bucket => {
    const value = rows.reduce((n, r) => n + Math.round(r.amount * 100), 0) / 100;
    return { label, value, late, tip: `${label}: ${money(value)}${rows.length ? " · " + rows.map((r) => r.what).join(", ") : ""}` };
  };
  const buckets: Bucket[] = [];
  const past = list.filter((x) => x.due_on < today).map(item);
  if (past.length) buckets.push(mk("Past due", past, true));
  const fut = list.filter((x) => x.due_on >= today && x.days <= span);
  if (group === "week") {
    for (let i = 0; i < Math.ceil((span + 1) / 7); i++) buckets.push(mk(fmtShort(T0 + i * 7 * DAY), fut.filter((x) => x.days >= i * 7 && x.days < i * 7 + 7).map(item)));
  } else {
    const d0 = new Date(T0); const endMs = T0 + span * DAY;
    for (let k = 0; ; k++) {
      const a = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k, 1); const b = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k + 1, 1);
      if (a > endMs) break;
      buckets.push(mk(monthLabel(a, k === 0), fut.filter((x) => { const t = ms(x.due_on); return t >= Math.max(a, T0) && t < b; }).map(item)));
    }
  }
  const shown = fut.length + past.length;
  const outside = list.filter((x) => x.due_on >= today && x.days > span);
  return { buckets, shown, outsideCount: outside.length, outsideSum: outside.reduce((n, x) => n + x.due, 0) };
}

export type Paid = { payment_date: string; amount: number | string; what: string };
/** Past buckets for money actually paid, newest bucket last. */
export function historyBuckets(pays: Paid[], today: string, span: number, group: "week" | "month", money: (n: number) => string) {
  const T0 = ms(today);
  const rows = pays.filter((p) => p.payment_date <= today).map((p) => ({ ...p, age: Math.round((T0 - ms(p.payment_date)) / DAY), amt: Number(p.amount) }));
  const inR = rows.filter((x) => x.age <= span);
  const mk = (label: string, rs: typeof rows): Bucket => {
    const value = rs.reduce((n, r) => n + Math.round(r.amt * 100), 0) / 100;
    return { label, value, tip: `${label}: ${money(value)}${rs.length ? " · " + rs.map((r) => `${r.what} ${money(r.amt)} on ${r.payment_date}`).join(", ") : ""}` };
  };
  const buckets: Bucket[] = [];
  if (group === "week") {
    for (let j = Math.ceil((span + 1) / 7) - 1; j >= 0; j--) buckets.push(mk(fmtShort(T0 - (7 * j + 6) * DAY), inR.filter((x) => x.age >= 7 * j && x.age < 7 * j + 7)));
  } else {
    const d0 = new Date(T0 - span * DAY);
    let a = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1); let k = 0;
    while (a <= T0) {
      const d = new Date(a); const b = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
      buckets.push(mk(monthLabel(a, k === 0), inR.filter((x) => { const t = ms(x.payment_date); return t >= a && t < b; })));
      a = b; k++;
    }
  }
  const outside = rows.filter((x) => x.age > span);
  return { buckets, shown: inR.length, outsideCount: outside.length, outsideSum: outside.reduce((n, x) => n + x.amt, 0), oldest: rows.length ? Math.max(...rows.map((x) => x.age)) : 0 };
}

type CycleOrder = { order_date: string; cycle_started_on?: string | null; production_done_on?: string | null; delivered_on: string | null; status: string };
/** The day an order's cycle ended: delivery (decision 287). */
export const cycleEnd = (o: { delivered_on: string | null }): string | null => o.delivered_on;

/**
 * Cycle time: days from the start of production to delivery, counting up to today until then; null when canceled and while
 * Pending (decision 177). The database sets the start from the deposit or the status, or from the date the user entered (decision 287).
 */
export function cycleDays(o: CycleOrder, today: string): number | null {
  if (o.status === "canceled" || o.status === "pending") return null;
  return Math.max(0, daysBetween(o.cycle_started_on ?? o.order_date, cycleEnd(o) ?? today));
}
export const cycleLabel = (n: number | null): string => (n === null ? "—" : `${n} day${n === 1 ? "" : "s"}`);

/**
 * Production time: days from the start of production until the order was ready to ship (the date entered, or the day it was
 * marked Shipped). An order still in production counts up to today; one past that stage with no ready date has none.
 */
export function productionDays(o: CycleOrder, today: string): number | null {
  if (o.status === "canceled" || o.status === "pending") return null;
  let end = o.production_done_on ?? (o.status === "in_production" ? today : null);
  if (end === null) return null;
  if (o.delivered_on && end > o.delivered_on) end = o.delivered_on;
  return Math.max(0, daysBetween(o.cycle_started_on ?? o.order_date, end));
}

/**
 * Average cycle time of a supplier's DELIVERED orders (decisions 203 and 287). An order still on its way does not move the
 * figure. Returns null when there is nothing to average.
 */
export function averageCycle(orders: CycleOrder[]): { days: number; orders: number } | null {
  const done = orders.filter((o) => o.status === "delivered" && o.delivered_on);
  if (done.length === 0) return null;
  const total = done.reduce((sum, o) => sum + (cycleDays(o, o.delivered_on as string) ?? 0), 0);
  return { days: Math.round((total / done.length) * 10) / 10, orders: done.length };
}
/**
 * A supplier's average production, shipping and cycle time, all over the same orders (decision 321): delivered orders with a
 * ready to ship date, 0-day ones included, so production plus shipping comes to the cycle. Null when there are none.
 */
export function supplierAverages(orders: CycleOrder[]): { production: number; shipping: number; cycle: number; orders: number } | null {
  const done = orders.filter((o) => o.status === "delivered" && o.delivered_on && o.production_done_on);
  if (done.length === 0) return null;
  const mean = (of: (o: CycleOrder) => number) => Math.round((done.reduce((sum, o) => sum + of(o), 0) / done.length) * 10) / 10;
  return {
    production: mean((o) => productionDays(o, o.delivered_on as string) ?? 0),
    shipping: mean((o) => Math.max(0, daysBetween(o.production_done_on as string, o.delivered_on as string))),
    cycle: mean((o) => cycleDays(o, o.delivered_on as string) ?? 0),
    orders: done.length,
  };
}
export const averageCycleLabel = (days: number | null | undefined): string => (days === null || days === undefined ? "—" : `${days} day${days === 1 ? "" : "s"}`);
