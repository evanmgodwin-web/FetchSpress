"use client";

import { useEffect } from "react";

/**
 * Remembers a list screen's search, filter and page when the person opens something from it (an order, a product), and puts
 * them back when they come back with the browser's Back button (decision 101). Mounted once in the root layout.
 * A fresh visit to the list (from the menu, say) is not a Back, so it starts clean.
 */
const KEY = "fs:listreturn";
const FRESH_MS = 60 * 60 * 1000;
type Saved = { path: string; search: string; at: number };
let lastPop = 0;

export function NavMemory() {
  useEffect(() => {
    const onPop = () => { lastPop = Date.now(); };
    // Leaving a list for another screen: note where we were, including the search and page.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const to = new URL(a.href, window.location.href);
      if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return;
      if (!window.location.search) { try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ } return; }
      try { sessionStorage.setItem(KEY, JSON.stringify({ path: window.location.pathname, search: window.location.search, at: Date.now() } satisfies Saved)); } catch { /* storage unavailable */ }
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick, true);
    return () => { window.removeEventListener("popstate", onPop); document.removeEventListener("click", onClick, true); };
  }, []);
  return null;
}

/** On a list screen: after a Back, return to the search, filter and page it was left on. */
export function restoreListState(pathname: string, go: (href: string) => void) {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Saved;
    if (saved.path !== pathname || Date.now() - saved.at > FRESH_MS) return;
    if (Date.now() - lastPop > 3000) return; // not a Back: a fresh visit starts clean
    sessionStorage.removeItem(KEY);
    if (window.location.search !== saved.search) go(`${pathname}${saved.search}`);
  } catch { /* storage unavailable */ }
}
