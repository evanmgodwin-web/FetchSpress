/** Paging for the list screens (decision 99): which page, how many to a page, and the page numbers to show. */
export const PAGE_SIZES = [25, 50, 100, 200] as const;
export const DEFAULT_PAGE_SIZE = 50;

export type PageSel = { page: number; pageSize: number; offset: number };

/** Reads ?page= and ?pp= from the address. Anything unusable falls back to page 1 and 50 to a page. */
export function parsePaging(sp: { page?: string; pp?: string }): PageSel {
  const pp = Number(sp.pp);
  const pageSize = (PAGE_SIZES as readonly number[]).includes(pp) ? pp : DEFAULT_PAGE_SIZE;
  const n = Math.floor(Number(sp.page));
  const page = Number.isFinite(n) && n >= 1 ? Math.min(n, 100000) : 1;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export const lastPage = (total: number, pageSize: number): number => Math.max(1, Math.ceil(Math.max(0, total) / pageSize));

/** "Showing 51–100 of 2,340", or "No results" when there is nothing. */
export function rangeLabel(page: number, pageSize: number, total: number, noun = "results"): string {
  if (total <= 0) return `No ${noun}`;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return `Showing ${from.toLocaleString("en-US")}–${to.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
}

/** The page numbers to show, with "gap" where some are skipped: 1 … 4 5 6 … 20. Always includes the first, last and current pages. */
export function pageWindow(current: number, last: number, around = 1): (number | "gap")[] {
  const keep = new Set<number>([1, last]);
  for (let i = current - around; i <= current + around; i++) if (i >= 1 && i <= last) keep.add(i);
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((n, i) => {
    if (i > 0) { const prev = sorted[i - 1]; if (n - prev === 2) out.push(prev + 1); else if (n - prev > 2) out.push("gap"); }
    out.push(n);
  });
  return out;
}

/** An address for a list screen with these settings (empty values are left out; page 1 is not written). */
export function pagingHref(base: string, params: Record<string, string | undefined>, page: number, pageSize?: number): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && k !== "page" && k !== "pp") u.set(k, v);
  if (pageSize && pageSize !== DEFAULT_PAGE_SIZE) u.set("pp", String(pageSize));
  if (page > 1) u.set("page", String(page));
  const qs = u.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Splits a list into groups, for requests that name many ids (the address of a request has a length limit). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Words typed in the search box, made safe to put inside a filter (a few characters have a meaning there). */
export const searchWords = (q: string): string[] =>
  [...new Set(q.toLowerCase().replace(/[,()*%_\\"']/g, " ").split(/\s+/).filter(Boolean))].slice(0, 8);
