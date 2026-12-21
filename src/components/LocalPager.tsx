"use client";

import { lastPage, pageWindow, rangeLabel } from "@/lib/paging";

/**
 * The page buttons for a list that lives inside a card on a screen (decision 195; registered in docs/Design-System.md). `LocalPageInfo` (where you are, and Per page) goes above the list at the right and `LocalPager` (the page buttons) below it, as on the list screens. They look like the
 * list-screen pager (`Pagination`) but keeps the page in the component, not in the address, so a card's list can page without leaving the
 * screen. The caller owns `page` and `pageSize` and slices its own rows. Nothing shows while everything fits on the first page.
 */
type P = { page: number; pageSize: number; total: number; sizes: readonly number[]; onPage: (p: number) => void; onSize: (n: number) => void; noun?: string };

export function LocalPageInfo({ page, pageSize, total, sizes, onSize, noun = "tasks" }: Omit<P, "onPage">) {
  if (total <= sizes[0]) return null;
  return (
    <div className="lp-top">
      <span className="pageinfo">
        <span className="pagerrange" role="status">{rangeLabel(page, pageSize, total, noun)}</span>
        <span className="pagersize">
          <span className="muted small">Per page</span>
          {sizes.map((n) => n === pageSize
            ? <span key={n} className="pgbtn on" aria-current="true">{n}</span>
            : <button key={n} type="button" className="pgbtn" onClick={() => onSize(n)}>{n}</button>)}
        </span>
      </span>
    </div>
  );
}

export function LocalPager({ page, pageSize, total, sizes, onPage }: Omit<P, "onSize" | "noun">) {
  if (total <= sizes[0]) return null;
  const last = lastPage(total, pageSize);
  if (last <= 1) return null;
  const win = pageWindow(page, last);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="pagerpages">
        {page > 1 ? <button type="button" className="pgbtn" onClick={() => onPage(page - 1)}>‹ Previous</button> : <span className="pgbtn off" aria-disabled="true">‹ Previous</span>}
        {win.map((n, i) => n === "gap"
          ? <span key={`g${i}`} className="pggap" aria-hidden="true">…</span>
          : n === page
            ? <span key={n} className="pgbtn on" aria-current="page">{n}</span>
            : <button key={n} type="button" className="pgbtn" onClick={() => onPage(n)} aria-label={`Page ${n}`}>{n}</button>)}
        {page < last ? <button type="button" className="pgbtn" onClick={() => onPage(page + 1)}>Next ›</button> : <span className="pgbtn off" aria-disabled="true">Next ›</span>}
      </span>
    </nav>
  );
}
