// Date arithmetic for the shared date picker (decision 125). Dates are plain YYYY-MM-DD text, never JavaScript local time,
// so a date can never shift by a day because of a time zone.
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS_SHORT = ["S", "M", "T", "W", "T", "F", "S"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const p2 = (n: number) => String(n).padStart(2, "0");
export const toIso = (y: number, m: number, d: number): string => `${String(y).padStart(4, "0")}-${p2(m)}-${p2(d)}`;

/** A real calendar date (month 1-12) from YYYY-MM-DD, or null for anything else (including 2026-02-30). */
export function parseIso(s: string | null | undefined): { y: number; m: number; d: number } | null {
  const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!x) return null;
  const y = Number(x[1]), m = Number(x[2]), d = Number(x[3]);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && m >= 1 && m <= 12 ? { y, m, d } : null;
}

const fromUtc = (t: Date) => toIso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());

export function addDays(iso: string, n: number): string {
  const p = parseIso(iso)!;
  return fromUtc(new Date(Date.UTC(p.y, p.m - 1, p.d + n)));
}

/** Moves by whole months and keeps the day when it fits (Jan 31 + 1 month = Feb 28 or 29). */
export function addMonths(iso: string, n: number): string {
  const p = parseIso(iso)!;
  const idx = p.y * 12 + (p.m - 1) + n;
  const y = Math.floor(idx / 12), m = (idx % 12 + 12) % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return toIso(y, m, Math.min(p.d, last));
}

export const weekday = (iso: string): number => { const p = parseIso(iso)!; return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); };

export type Cell = { iso: string; day: number; inMonth: boolean };

/** Six weeks (42 days) starting on Sunday that cover the month, so the grid never changes height. */
export function monthGrid(y: number, m: number): Cell[] {
  const first = toIso(y, m, 1);
  const start = addDays(first, -weekday(first));
  const out: Cell[] = [];
  for (let i = 0; i < 42; i++) {
    const iso = addDays(start, i);
    const p = parseIso(iso)!;
    out.push({ iso, day: p.d, inMonth: p.y === y && p.m === m });
  }
  return out;
}

export const monthTitle = (y: number, m: number): string => `${MONTHS[m - 1]} ${y}`;

/** "Sunday, December 13, 2026", for screen readers. */
export function longDate(iso: string): string {
  const p = parseIso(iso);
  return p ? `${WEEKDAYS[weekday(iso)]}, ${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : "";
}
