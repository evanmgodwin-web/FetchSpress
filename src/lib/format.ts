export function money(amount: number | string | null | undefined, currency: string): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Number(amount));
}

/** Dates arrive as YYYY-MM-DD (or ISO timestamps); show them without time zone shifting. */
/** "Dec 23", with the year only when it is not the current one. `today` is the workspace's date (yyyy-mm-dd). */
export function fmtDayShort(d: string | null | undefined, today: string): string {
  const full = fmtDate(d);
  return d && d.slice(0, 4) === today.slice(0, 4) ? full.replace(/, \d{4}$/, "") : full;
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export const STATUSES = ["pending", "in_production", "shipped", "delivered", "canceled"] as const;
export type OrderStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Pending",
  in_production: "In production",
  shipped: "Shipped",
  delivered: "Delivered",
  canceled: "Canceled",
};
export const STATUS_TAG: Record<OrderStatus, string> = {
  pending: "tag",
  in_production: "tag info",
  shipped: "tag info",
  delivered: "tag ok",
  canceled: "tag late",
};

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isStatus = (s: string): s is OrderStatus => (STATUSES as readonly string[]).includes(s);
