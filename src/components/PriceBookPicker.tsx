"use client";

import { useEffect, useRef, useState } from "react";
import { searchOrderProducts } from "@/app/(app)/orders/product-search-actions";
import { productThumbnails } from "@/app/(app)/orders/thumb-actions";
import { Avatar } from "@/components/Avatar";
import { CostInput } from "@/components/CostInput";
import { FunLoader } from "@/components/FunLoader";
import type { OrderHit } from "@/lib/orderDraft";

/**
 * The body of "Add to price book" (decision 275): the product search of New order (decisions 111 and 163). Tick one or more products,
 * type each cost, and save them together. It sits inside the form, so resetting the form clears it.
 */
export function PriceBookPicker({ supplierId }: { supplierId: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<OrderHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<OrderHit[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const seq = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const form = box.current?.closest("form");
    const clear = () => { setQ(""); setSel([]); };
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, []);

  useEffect(() => {
    const typed = q.trim();
    const mine = ++seq.current;
    if (!typed) { setHits([]); setSearching(false); setError(null); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await searchOrderProducts(supplierId, typed);
        if (mine !== seq.current) return; // a newer search has started
        if (!res.ok) { setError(res.error); setHits([]); return; }
        setError(null); setHits(res.hits);
        const need = res.hits.map((h) => h.id).filter((id) => !asked.current.has(id));
        need.forEach((id) => asked.current.add(id));
        if (need.length) productThumbnails(need).then((got) => setThumbs((x) => ({ ...x, ...got }))).catch(() => need.forEach((id) => asked.current.delete(id)));
      } catch {
        if (mine === seq.current) { setError("The search could not run. Check your connection and try again."); setHits([]); }
      } finally {
        if (mine === seq.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, supplierId]);

  const chosen = new Set(sel.map((h) => h.id));
  const toggle = (h: OrderHit) => setSel((s) => (s.some((x) => x.id === h.id) ? s.filter((x) => x.id !== h.id) : [...s, h]));
  const pic = (h: OrderHit) => thumbs[h.id]
    ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={thumbs[h.id]} alt="" decoding="async" />
    : <Avatar name={h.name} />;

  return (
    <div ref={box} className="stack">
      <label className="field"><span>Search the catalogue by name, SKU or GTIN</span>
        <input name="product_search" value={q} placeholder="Start typing…" autoComplete="off" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></label>
      {q.trim() && (
        <div className="picklist">
          {searching && <FunLoader kind="search" label="Searching the catalogue" compact />}
          {error && <div className="small" role="alert" style={{ padding: 10, color: "var(--bad)" }}>{error}</div>}
          {!searching && !error && hits.length === 0 && <div className="muted small" style={{ padding: 10 }}>No products match.</div>}
          {hits.map((h) => (
            <button type="button" className="pick" key={h.id} disabled={h.linked} aria-pressed={chosen.has(h.id)} onClick={() => toggle(h)}>
              <span className="row" style={{ minWidth: 0, gap: 10, flexWrap: "nowrap" }}><span className="pickbox" aria-hidden="true">{chosen.has(h.id) ? "✓" : ""}</span>{pic(h)}<span style={{ minWidth: 0 }}><b>{h.name}</b> <span className="mono muted">{h.sku}</span></span></span>
              {h.linked && <span className="small muted" style={{ whiteSpace: "nowrap" }}>Already added</span>}
            </button>
          ))}
        </div>
      )}
      {sel.map((h) => (
        <div key={h.id} className="pbline">
          <input type="hidden" name="product_id" value={h.id} />
          {pic(h)}
          <span className="pbname"><b>{h.name}</b><span className="mono muted small">{h.sku}</span></span>
          <label className="field pbcost"><span>Unit cost</span><CostInput name={`cost_${h.id}`} placeholder="e.g. 8.40" required className="mono" /></label>
          <button type="button" className="linkbtn" aria-label={`Remove ${h.name}`} onClick={() => toggle(h)}>Remove</button>
        </div>
      ))}
      <button type="submit" className="primary" disabled={sel.length === 0}>{sel.length > 1 ? `Add ${sel.length} prices` : "Add price"}</button>
    </div>
  );
}
