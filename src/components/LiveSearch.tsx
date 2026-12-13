"use client";

import { useEffect, useRef, useState } from "react";
import { matchesSearch } from "@/lib/liveSearch";

/**
 * Search box for the list screens (decision 88). The list filters as you type, with no waiting and no page reload:
 * every item on the page carries data-search (its searchable text) and is hidden when it does not match.
 * The address keeps the search (?q=) so a reload or a shared link shows the same list, and links marked
 * data-keep-q carry it along when you switch view or filter.
 */
export function LiveSearch({ initial, placeholder, label, emptyText = "Nothing matches" }: { initial: string; placeholder: string; label: string; emptyText?: string }) {
  const [q, setQ] = useState(initial);
  const first = useRef(true);

  // Runs after every render, so rows that arrive when the page data refreshes are filtered too.
  useEffect(() => {
    const items = document.querySelectorAll<HTMLElement>("[data-search]");
    let shown = 0;
    items.forEach((el) => {
      const hit = matchesSearch(el.dataset.search ?? "", q);
      if (hit) { el.removeAttribute("data-hide"); shown++; } else el.setAttribute("data-hide", "");
    });
    // The page's own "nothing matches" note (an element marked data-live-empty) shows only when every item is hidden.
    const note = document.querySelector<HTMLElement>("[data-live-empty]");
    if (note) {
      if (items.length > 0 && shown === 0) { note.textContent = `${emptyText} “${q.trim()}”.`; note.removeAttribute("data-hide"); } else note.setAttribute("data-hide", "");
    }
    if (first.current) { first.current = false; return; } // opening the page leaves the address as it is
    const url = new URL(window.location.href);
    if (q.trim()) url.searchParams.set("q", q); else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
    document.querySelectorAll<HTMLAnchorElement>("a[data-keep-q]").forEach((a) => {
      const u = new URL(a.getAttribute("href") ?? "", window.location.origin);
      if (q.trim()) u.searchParams.set("q", q); else u.searchParams.delete("q");
      a.setAttribute("href", `${u.pathname}${u.search}`);
    });
  });

  return (
    <div className="search" role="search">
      <label className="sr" htmlFor="live-search">{label}</label>
      <input id="live-search" type="search" value={q} placeholder={placeholder} autoComplete="off" onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); if (e.key === "Escape") setQ(""); }} />
    </div>
  );
}
