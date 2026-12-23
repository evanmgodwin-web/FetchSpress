import { DEFAULT_SNOOZE_DAYS, SNOOZE_CHOICES } from "@/lib/snooze";

/** Browser-side bits of snoozing (decision 248): the remembered length and its wording. */
export { DEFAULT_SNOOZE_DAYS, SNOOZE_CHOICES };
export const SNOOZE_KEY = "fs:snooze-days";

export function readLastSnooze(): number {
  try { const n = Number(localStorage.getItem(SNOOZE_KEY)); if (SNOOZE_CHOICES.some((c) => c.days === n)) return n; } catch { /* storage unavailable */ }
  return DEFAULT_SNOOZE_DAYS;
}
export const lengthLabel = (days: number) => SNOOZE_CHOICES.find((c) => c.days === days)?.label.toLowerCase().replace("tomorrow", "1 day") ?? `${days} days`;
export function snoozeUntilLabel(days: number): string {
  const d = new Date(); d.setDate(d.getDate() + days);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
