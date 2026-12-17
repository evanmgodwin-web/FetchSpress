import Link from "next/link";
import { PAGE_SIZES, lastPage, pageWindow, pagingHref, rangeLabel } from "@/lib/paging";

type PagerProps = { base: string; params: Record<string, string | undefined>; page: number; pageSize: number; total: number; noun?: string };

/**
 * Where you are ("Showing 51–100 of 2,340") and how many to a page (decision 159). On a list screen it goes in the search row,
 * at the right of the stretched search box: `<SearchRow><LiveSearch …/><PageInfo …/></SearchRow>`.
 */
export function PageInfo({ base, params, page, pageSize, total, noun = "results" }: PagerProps) {
  if (total <= PAGE_SIZES[0]) return null;
  const href = (p: number, size = pageSize) => pagingHref(base, params, p, size);
  return (
    <div className="pageinfo">
      <span className="pagerrange" role="status">{rangeLabel(page, pageSize, total, noun)}</span>
      <span className="pagersize">
        <span className="muted small">Per page</span>
        {PAGE_SIZES.map((n) => n === pageSize
          ? <span key={n} className="pgbtn on" aria-current="true">{n}</span>
          : <Link key={n} className="pgbtn" href={href(1, n)} data-keep-q>{n}</Link>)}
      </span>
    </div>
  );
}

/**
 * The page buttons for the list screens (decisions 99, 159): Previous / numbered pages / Next, centered at the bottom of the list.
 * Plain links, so a page can be bookmarked or shared, and it keeps the search and layout in the address. `params` are the other
 * settings in the address (q, view, filters) to carry along. A screen with a search row shows where you are and the page size there
 * (PageInfo) and passes `info={false}`; a screen without one leaves `info` on and gets them in a line above the buttons.
 */
export function Pagination({ base, params, page, pageSize, total, noun = "results", info = true }: PagerProps & { info?: boolean }) {
  if (total <= PAGE_SIZES[0]) return null; // everything fits on one short page
  const last = lastPage(total, pageSize);
  const href = (p: number, size = pageSize) => pagingHref(base, params, p, size);
  const win = pageWindow(page, last);
  return (
    <nav className="pager" aria-label="Pages">
      {info && <PageInfo base={base} params={params} page={page} pageSize={pageSize} total={total} noun={noun} />}
      <span className="pagerpages">
        {page > 1 ? <Link className="pgbtn" href={href(page - 1)} data-keep-q rel="prev">‹ Previous</Link> : <span className="pgbtn off" aria-disabled="true">‹ Previous</span>}
        {win.map((n, i) => n === "gap"
          ? <span key={`g${i}`} className="pggap" aria-hidden="true">…</span>
          : n === page
            ? <span key={n} className="pgbtn on" aria-current="page">{n}</span>
            : <Link key={n} className="pgbtn" href={href(n)} data-keep-q aria-label={`Page ${n}`}>{n}</Link>)}
        {page < last ? <Link className="pgbtn" href={href(page + 1)} data-keep-q rel="next">Next ›</Link> : <span className="pgbtn off" aria-disabled="true">Next ›</span>}
      </span>
    </nav>
  );
}
