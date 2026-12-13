import Link from "next/link";
import { PAGE_SIZES, lastPage, pageWindow, pagingHref, rangeLabel } from "@/lib/paging";

/**
 * Page links for the list screens (decision 99): where you are ("Showing 51–100 of 2,340"), Previous / numbered pages / Next, and
 * how many to a page. Plain links, so a page can be bookmarked or shared, and it keeps the search and layout in the address.
 * `params` are the other settings in the address (q, view, filters) to carry along.
 */
export function Pagination({ base, params, page, pageSize, total, noun = "results" }: {
  base: string; params: Record<string, string | undefined>; page: number; pageSize: number; total: number; noun?: string;
}) {
  if (total <= PAGE_SIZES[0]) return null; // everything fits on one short page
  const last = lastPage(total, pageSize);
  const href = (p: number, size = pageSize) => pagingHref(base, params, p, size);
  const win = pageWindow(page, last);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="pagerrange" role="status">{rangeLabel(page, pageSize, total, noun)}</span>
      <span className="pagerpages">
        {page > 1 ? <Link className="pgbtn" href={href(page - 1)} data-keep-q rel="prev">‹ Previous</Link> : <span className="pgbtn off" aria-disabled="true">‹ Previous</span>}
        {win.map((n, i) => n === "gap"
          ? <span key={`g${i}`} className="pggap" aria-hidden="true">…</span>
          : n === page
            ? <span key={n} className="pgbtn on" aria-current="page">{n}</span>
            : <Link key={n} className="pgbtn" href={href(n)} data-keep-q aria-label={`Page ${n}`}>{n}</Link>)}
        {page < last ? <Link className="pgbtn" href={href(page + 1)} data-keep-q rel="next">Next ›</Link> : <span className="pgbtn off" aria-disabled="true">Next ›</span>}
      </span>
      <span className="pagersize">
        <span className="muted small">Per page</span>
        {PAGE_SIZES.map((n) => n === pageSize
          ? <span key={n} className="pgbtn on" aria-current="true">{n}</span>
          : <Link key={n} className="pgbtn" href={href(1, n)} data-keep-q>{n}</Link>)}
      </span>
    </nav>
  );
}
