"use client";

import { useRouter } from "next/navigation";

export type SortChoice = { value: string; label: string; href: string };

/**
 * The "Sort" menu at the right of a list's search row (decision 243): one choice per column and direction, plus the normal order.
 * Choosing one goes to its address (built with pagingHref on the server so the filters and page size are kept) with whatever is
 * typed in the search box carried along. `value` is the current choice; a sort set another way (a column title) shows as "Column title".
 */
export function SortSelect({ choices, value, label = "Sort" }: { choices: SortChoice[]; value: string; label?: string }) {
  const router = useRouter();
  const known = choices.some((c) => c.value === value);
  return (
    <label className="sortsel">
      <span className="muted small">{label}</span>
      <select
        value={known ? value : "__other"}
        aria-label={`${label} by`}
        onChange={(e) => {
          const c = choices.find((x) => x.value === e.target.value);
          if (!c) return;
          const u = new URL(c.href, window.location.origin);
          const typed = document.querySelector<HTMLInputElement>("#live-search")?.value.trim() ?? "";
          if (typed) u.searchParams.set("q", typed); else u.searchParams.delete("q");
          router.push(`${u.pathname}${u.search}`);
        }}
      >
        {!known && <option value="__other" disabled>Column title</option>}
        {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    </label>
  );
}
