"use client";

import { Fragment, useState, type ReactNode } from "react";
import { LocalPager } from "@/components/LocalPager";
import { QvList, type RowCol } from "@/components/QvList";
import { matchesSearch } from "@/lib/liveSearch";

export type FoldRow = {
  id: string;
  /** What the search box looks in (lower case, see searchText). */
  search: string;
  /** One value per sort choice; numbers sort high or low, text sorts A to Z. A missing value goes last. */
  keys?: Record<string, string | number | null>;
  /** The rendered QvRow. */
  node: ReactNode;
};
export type FoldSort = { value: string; label: string; key: string; dir: "asc" | "desc" };

const PAGE = 25;

/**
 * A list inside a section of a record's page, with its own search box (and, optionally, a sort choice), kept separate from the list
 * screens' search so two can sit on one page. With `preview`, only that many rows show until "Show all" is chosen.
 */
export function FoldList({ label, head, fit, rows, placeholder, sorts, preview, noun, empty }: {
  label: string; head: [string, string]; fit?: { cols?: RowCol[]; action?: boolean; plain?: boolean; menus?: boolean };
  rows: FoldRow[]; placeholder: string; sorts?: FoldSort[]; preview?: number; noun: string; empty: string;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(sorts?.[0]?.value ?? "");
  const [all, setAll] = useState(!preview);
  const [page, setPage] = useState(1);
  if (rows.length === 0) return <p className="sp-none">{empty}</p>;
  const by = sorts?.find((s) => s.value === sort);
  const found = rows.filter((r) => matchesSearch(r.search, q));
  if (by) {
    found.sort((a, b) => {
      const x = a.keys?.[by.key] ?? null, y = b.keys?.[by.key] ?? null;
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return by.dir === "asc" ? d : -d;
    });
  }
  const size = all ? PAGE : preview!;
  const at = all ? Math.min(page, Math.max(1, Math.ceil(found.length / PAGE))) : 1;
  const shown = found.slice((at - 1) * size, at * size);
  return (
    <>
      {all && (
        <div className="foldtools">
          <input type="search" value={q} placeholder={placeholder} aria-label={placeholder} autoComplete="off" onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          {sorts && (
            <select value={sort} aria-label="Sort by" onChange={(e) => { setSort(e.target.value); setPage(1); }}>
              {sorts.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          )}
        </div>
      )}
      {shown.length === 0 ? <p className="sp-none">No {noun} match “{q.trim()}”.</p> : <QvList label={label} head={head} fit={fit}>{shown.map((r) => <Fragment key={r.id}>{r.node}</Fragment>)}</QvList>}
      {all && <LocalPager page={at} pageSize={PAGE} total={found.length} sizes={[PAGE]} onPage={setPage} />}
      {preview && rows.length > preview && (
        <button type="button" className="linkbtn foldmore" onClick={() => { setAll(!all); setQ(""); setPage(1); }}>{all ? "Show fewer" : `Show all ${rows.length} ${noun}`}</button>
      )}
    </>
  );
}
