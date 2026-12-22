import Link from "next/link";
import type { ReactNode } from "react";
import type { SortSel } from "@/lib/sort";

/**
 * A column title that sorts the list when clicked (decision 136). First click sorts the column A to Z (smallest first),
 * the next reverses it, the next puts the list back in its normal order. The arrow beside the title shows the way; it is
 * faint on hover for a column that is not sorted. Build `href` with sortHref() so the search, filters and page size are kept.
 */
export function SortTh({ label, col, sel, href, className, lead }: { label: ReactNode; col: string; sel: SortSel; href: string; className?: string; lead?: ReactNode }) {
  const on = sel?.key === col;
  const dir = on ? sel.dir : undefined;
  return (
    <th className={className} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}>
      {lead}
      <Link href={href} data-keep-q className={`sorth${on ? ` on ${dir}` : ""}`}>
        <span>{label}</span>
        <svg viewBox="0 0 10 14" aria-hidden="true"><path className="u" d="M5 1L9 6H1z" /><path className="d" d="M5 13L1 8h8z" /></svg>
      </Link>
    </th>
  );
}

/** The same choice for a list of cards, which has no column titles: a small row of sort chips (Suppliers). */
export function SortBar({ options, sel, hrefFor }: { options: [string, string][]; sel: SortSel; hrefFor: (key: string) => string }) {
  return (
    <div className="sortbar" role="group" aria-label="Sort by">
      <span className="muted small">Sort by</span>
      {options.map(([key, label]) => {
        const on = sel?.key === key;
        return (
          <Link key={key} href={hrefFor(key)} data-keep-q className={`chip${on ? " on" : ""}`} aria-current={on ? "true" : undefined}>
            {label}{on && <span className="sortarrow" aria-label={sel.dir === "asc" ? "ascending" : "descending"}>{sel.dir === "asc" ? "↑" : "↓"}</span>}
          </Link>
        );
      })}
    </div>
  );
}
