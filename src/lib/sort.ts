import { pagingHref } from "@/lib/paging";

/** Column sorting on the list screens (decision 136): which column and which way, kept in the address as ?sort=…&dir=desc. */
export type SortDir = "asc" | "desc";
export type SortSel = { key: string; dir: SortDir } | null;

/** Reads ?sort= and ?dir= from the address. Only a column the screen offers counts; anything else means "no sort" (the normal order). */
export function parseSort(sp: { sort?: string; dir?: string }, allowed: readonly string[]): SortSel {
  const key = sp.sort ?? "";
  if (!allowed.includes(key)) return null;
  return { key, dir: sp.dir === "desc" ? "desc" : "asc" };
}

/** Columns where the useful first look is largest or newest first (dates): their first click sorts descending. */
const DESC_FIRST = new Set(["activity", "date"]);

/** What clicking a column title does: first click sorts that column A to Z (smallest first; newest first for a date column), the next reverses it, the next goes back to the normal order. */
export function nextSort(cur: SortSel, key: string): SortSel {
  const first: SortDir = DESC_FIRST.has(key) ? "desc" : "asc";
  if (!cur || cur.key !== key) return { key, dir: first };
  return cur.dir === first ? { key, dir: first === "asc" ? "desc" : "asc" } : null;
}

/** The address parts for a sort (ascending is the default, so only descending writes ?dir=). */
export function sortParams(sel: SortSel): { sort?: string; dir?: string } {
  return sel ? { sort: sel.key, dir: sel.dir === "desc" ? "desc" : undefined } : {};
}

/** One column in a list's Sort menu: its heading and the wording of its two directions, in the order they are listed. */
export type SortColumn = [key: string, heading: string, first: [SortDir, string], second: [SortDir, string]];

/** The choices of the Sort dropdown (decision 265): "Default order", then each column both ways, each going back to page 1. */
export function sortChoicesFor(base: string, params: Record<string, string | undefined>, pageSize: number, columns: SortColumn[]) {
  const href = (sel: SortSel) => pagingHref(base, { ...params, ...sortParams(sel) }, 1, pageSize);
  return [
    { value: "", label: "Default order", href: href(null) },
    ...columns.flatMap(([key, heading, first, second]) => [first, second].map(([dir, short]) => ({ value: `${key}:${dir}`, label: `${heading}, ${short.startsWith("A") || short.startsWith("Z") ? short : short.toLowerCase()}`, group: heading, short, href: href({ key, dir }) }))),
  ];
}

/** Where clicking a column title goes: the same list and filters, sorted the next way, back on page 1. */
export function sortHref(base: string, params: Record<string, string | undefined>, cur: SortSel, key: string, pageSize?: number): string {
  return pagingHref(base, { ...params, ...sortParams(nextSort(cur, key)) }, 1, pageSize);
}
