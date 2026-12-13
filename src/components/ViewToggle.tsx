"use client";

import { useEffect, useState } from "react";

/**
 * The Table / Cards switch on list screens (decision 96). It switches at once with no page load: both layouts are already on the
 * page, so it only flips the "cardsview" class on the list's wrapper (the element with id targetId). The highlight slides
 * between the two choices. The address keeps ?view=cards so a reload or shared link shows the same layout, and links marked
 * data-keep-q carry the choice along.
 */
export function ViewToggle({ initial, targetId }: { initial: "table" | "cards"; targetId: string }) {
  const [view, setView] = useState<"table" | "cards">(initial);

  // Runs after every render so the wrapper keeps the choice when the page data refreshes underneath it.
  useEffect(() => {
    document.getElementById(targetId)?.classList.toggle("cardsview", view === "cards");
  });

  function choose(next: "table" | "cards") {
    if (next === view) return;
    setView(next);
    const url = new URL(window.location.href);
    if (next === "cards") url.searchParams.set("view", "cards"); else url.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", url);
    document.querySelectorAll<HTMLAnchorElement>("a[data-keep-q]").forEach((a) => {
      const u = new URL(a.getAttribute("href") ?? "", window.location.origin);
      if (next === "cards") u.searchParams.set("view", "cards"); else u.searchParams.delete("view");
      a.setAttribute("href", `${u.pathname}${u.search}`);
    });
  }

  return (
    <div className="seg segslide hide-m" role="group" aria-label="Layout" data-view={view}>
      <span className="segpill" aria-hidden="true" />
      <button type="button" aria-pressed={view === "table"} onClick={() => choose("table")}>Table</button>
      <button type="button" aria-pressed={view === "cards"} onClick={() => choose("cards")}>Cards</button>
    </div>
  );
}
