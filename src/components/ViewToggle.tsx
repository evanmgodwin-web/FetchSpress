"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * The Table / Cards switch on list screens (decision 96). It switches at once with no page load: both layouts are already on the
 * page, so it only flips the "cardsview" class on the list's wrapper (the element with id targetId). The highlight slides
 * between the two choices. The address keeps ?view=cards so a reload or shared link shows the same layout, and links marked
 * data-keep-q carry the choice along. The choice is also remembered per list screen in this browser (listKey, decision 146), so
 * a list opened fresh from the menu comes back in the layout it was last left in; an address that names a layout wins.
 * A list can also offer a Board (decision 214): it is a different page (the orders grouped by status), so choosing it, or leaving it,
 * goes to that address (`boardHref`) instead of flipping a class.
 */
type View = "table" | "cards" | "board" | "gantt";
const storeKey = (listKey: string) => `fs:view:${listKey}`;
function remembered(listKey: string): View | null {
  try { const v = localStorage.getItem(storeKey(listKey)); return v === "cards" || v === "table" || v === "board" || v === "gantt" ? v : null; } catch { return null; }
}
function carry(next: "table" | "cards") {
  const url = new URL(window.location.href);
  if (next === "cards") url.searchParams.set("view", "cards"); else url.searchParams.delete("view");
  window.history.replaceState(window.history.state, "", url);
  document.querySelectorAll<HTMLAnchorElement>("a[data-keep-q]").forEach((a) => {
    const u = new URL(a.getAttribute("href") ?? "", window.location.origin);
    if (next === "cards") u.searchParams.set("view", "cards"); else u.searchParams.delete("view");
    a.setAttribute("href", `${u.pathname}${u.search}`);
  });
}

export function ViewToggle({ initial, targetId, listKey, boardHref, ganttHref }: { initial: View; targetId: string; listKey: string; boardHref?: string; ganttHref?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [view, setView] = useState<View>(initial);

  // The toggle stays mounted when the page under it changes (Table to Gantt through the remembered layout, or the back button), so it
  // follows the layout the page was built for instead of keeping the one it first mounted with.
  useEffect(() => { setView(initial); }, [initial]);

  // Runs after every render so the wrapper keeps the choice when the page data refreshes underneath it.
  useEffect(() => {
    if (view !== "board" && view !== "gantt") document.getElementById(targetId)?.classList.toggle("cardsview", view === "cards");
  });

  // Arriving with no layout in the address: use the one this person last chose here.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("view")) return;
    const saved = remembered(listKey);
    if (saved === "board" && boardHref) { router.replace(boardHref); return; }
    if (saved === "gantt" && ganttHref) { router.replace(ganttHref); return; }
    if (saved === "cards") { setView("cards"); carry("cards"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(next: View) {
    if (next === view) return;
    setView(next);
    try { localStorage.setItem(storeKey(listKey), next); } catch { /* storage unavailable: the choice just is not remembered */ }
    // The search typed here goes along to the other layout (decision 214).
    const typed = new URLSearchParams(window.location.search).get("q");
    const withQ = (href: string) => { if (!typed) return href; const u = new URL(href, window.location.origin); u.searchParams.set("q", typed); return `${u.pathname}${u.search}`; };
    if (next === "board" && boardHref) { router.push(withQ(boardHref)); return; }
    if (next === "gantt" && ganttHref) { router.push(withQ(ganttHref)); return; }
    if (view === "board" || view === "gantt") { router.push(withQ(next === "cards" ? `${path}?view=cards` : path)); return; }
    if (next === "table" || next === "cards") carry(next);
  }

  return (
    <div className="seg segslide hide-m" role="group" aria-label="Layout" data-view={view}>
      <span className="segpill" aria-hidden="true" />
      <button type="button" aria-pressed={view === "table"} onClick={() => choose("table")}>Table</button>
      <button type="button" aria-pressed={view === "cards"} onClick={() => choose("cards")}>Cards</button>
      {boardHref && <button type="button" aria-pressed={view === "board"} onClick={() => choose("board")}>Board</button>}
      {ganttHref && <button type="button" aria-pressed={view === "gantt"} onClick={() => choose("gantt")}>Gantt</button>}
    </div>
  );
}
