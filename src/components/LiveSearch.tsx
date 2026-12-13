"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FunLoader } from "@/components/FunLoader";
import { matchesSearch } from "@/lib/liveSearch";

/**
 * Search box for the list screens (decision 88). The list filters as you type, with no waiting and no page reload:
 * every item on the page carries data-search (its searchable text) and is hidden when it does not match.
 * The address keeps the search (?q=) so a reload or a shared link shows the same list, and links marked
 * data-keep-q carry it along when you switch view or filter.
 *
 * On a paged list (server) the rows on screen are only one page, so after a short pause the whole list is searched on the server
 * and replaces what is shown, back on page 1 (decision 99). While that happens the rest of the list is dimmed and a note says so.
 * `listId` is the element holding the list, so it can be dimmed.
 */
export function LiveSearch({ initial, placeholder, label, emptyText = "Nothing matches", server = false, listId }: { initial: string; placeholder: string; label: string; emptyText?: string; server?: boolean; listId?: string }) {
  const [q, setQ] = useState(initial);
  const first = useRef(true);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [waiting, setWaiting] = useState(false);
  const asked = useRef(initial.trim());
  const searching = server && (waiting || pending);

  // After a pause in typing, search every product on the server.
  useEffect(() => {
    if (!server || first.current) return;
    const typed = q.trim();
    if (typed === asked.current) { setWaiting(false); return; }
    setWaiting(true);
    const t = setTimeout(() => {
      asked.current = typed;
      const url = new URL(window.location.href);
      if (typed) url.searchParams.set("q", typed); else url.searchParams.delete("q");
      url.searchParams.delete("page");
      setWaiting(false);
      startTransition(() => router.replace(`${url.pathname}${url.search}`));
    }, 350);
    return () => clearTimeout(t);
  }, [q, server]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dim the list while the rest of it is being searched.
  useEffect(() => {
    const el = listId ? document.getElementById(listId) : null;
    el?.classList.toggle("is-searching", searching);
    return () => el?.classList.remove("is-searching");
  }, [searching, listId]);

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
    if (!server) window.history.replaceState(window.history.state, "", url); // a paged list changes the address itself, when it searches the server
    document.querySelectorAll<HTMLAnchorElement>("a[data-keep-q]").forEach((a) => {
      const u = new URL(a.getAttribute("href") ?? "", window.location.origin);
      if (q.trim()) u.searchParams.set("q", q); else u.searchParams.delete("q");
      if (server) u.searchParams.delete("page"); // a new search starts on the first page
      a.setAttribute("href", `${u.pathname}${u.search}`);
    });
  });

  return (
    <div className="search" role="search">
      <label className="sr" htmlFor="live-search">{label}</label>
      <input id="live-search" type="search" value={q} placeholder={placeholder} autoComplete="off" onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); if (e.key === "Escape") setQ(""); }} />
      {searching && (
        <div className="searchnote" role="status">
          <FunLoader kind="search" label={q.trim() ? "Searching the rest of your warehouse" : "Bringing back the full list"} compact />
        </div>
      )}
    </div>
  );
}
