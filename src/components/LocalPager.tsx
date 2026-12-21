"use client";

import { lastPage, pageWindow } from "@/lib/paging";

/**
 * The page buttons for a list that lives inside a card on a screen (decision 195; registered in docs/Design-System.md). It shows only the page buttons (Previous, numbers, Next) below the list, and looks like the
 * list-screen pager (`Pagination`) but keeps the page in the component, not in the address, so a card's list can page without leaving the
 * screen. The caller owns `page` and `pageSize` and slices its own rows. Nothing shows while everything fits on the first page.
 */
export function LocalPager({ page, pageSize, total, sizes, onPage }: { page: number; pageSize: number; total: number; sizes: readonly number[]; onPage: (p: number) => void }) {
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
