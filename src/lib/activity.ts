/** What a product's last activity was (decision 166). The kinds come from the database function product_activity. */
const LABELS: Record<string, string> = {
  edited: "Product edited",
  price: "Supplier price changed",
  order: "Order",
  received: "Inventory received",
  carton_opened: "Carton opened",
  carton_restored: "Carton restored",
  adjusted: "Count corrected",
};

export function activityLabel(kind: string | null | undefined): string {
  return (kind && LABELS[kind]) || "Updated";
}

/** "Dec 18, 2026" in the workspace's own time zone, so the date matches what people there saw. */
export function fmtActivityDate(at: string, timeZone: string): string {
  return new Date(at).toLocaleDateString("en-US", { timeZone, dateStyle: "medium" });
}

/** "12/18/26" (month/day/year), the short form on a product card. */
export function fmtActivityShort(at: string, timeZone: string): string {
  return new Date(at).toLocaleDateString("en-US", { timeZone, month: "2-digit", day: "2-digit", year: "2-digit" });
}

/** "Dec 18, 2026, 9:23 PM" for the hover note. */
export function fmtActivityFull(at: string, timeZone: string): string {
  return new Date(at).toLocaleString("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" });
}
