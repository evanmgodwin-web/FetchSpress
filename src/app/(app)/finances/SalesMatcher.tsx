"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Chip } from "@/components/Chip";
import { FileDrop } from "@/components/FileDrop";
import { FunLoader } from "@/components/FunLoader";
import { SearchField } from "@/components/SearchField";
import { ShowAll } from "@/components/ShowAll";
import { readEtsySales, type SaleRow } from "@/lib/etsySales";
import { money } from "@/lib/format";
import { matcher, type MatchProduct, type Recommendation } from "@/lib/listingMatch";
import { importSales, setListing } from "./sales-actions";

export type Listing = { id: string; title: string; variation: string; sku: string; product_id: string | null; pieces_per_sale: number; ignored: boolean; matched_by: "sku" | "you" | null; sold: number; revenue: number | string };
export type PickProduct = MatchProduct & { archived: boolean };

const PREVIEW = 25;
const BATCH = 500;
type View = "review" | "linked" | "ignored";
const viewOf = (l: Listing): View => (l.ignored ? "ignored" : l.product_id ? "linked" : "review");

export function SalesMatcher({ listings, products, currency }: { listings: Listing[]; products: PickProduct[]; currency: string }) {
  const router = useRouter();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const count = (v: View) => listings.filter((l) => viewOf(l) === v).length;
  const [view, setView] = useState<View>("review");
  const [all, setAll] = useState(false);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const suggest = useMemo(() => matcher(products.filter((p) => !p.archived)), [products]);
  const shown = listings.filter((l) => viewOf(l) === view).sort((a, b) => Number(b.revenue) - Number(a.revenue));
  // No recommendation once a person has removed one (or unlinked the listing): their choice stands.
  function recommended(l: Listing) {
    if (viewOf(l) !== "review" || l.matched_by === "you") return undefined;
    const r = suggest(l.title, l.variation);
    return r ? { ...r, product: byId.get(r.id)! } : undefined;
  }
  const sure = listings.flatMap((l) => { const r = recommended(l); return r?.band === "High" ? [{ listing: l.id, productId: r.id }] : []; });
  const [accepting, setAccepting] = useState<{ done: number; total: number } | null>(null);

  async function acceptSure() {
    setMessage(null);
    setAccepting({ done: 0, total: sure.length });
    try {
      for (const [i, s] of sure.entries()) {
        const res = await setListing(s.listing, { productId: s.productId });
        if (!res.ok) { setMessage({ text: res.error ?? "That could not be saved.", bad: true }); break; }
        setAccepting({ done: i + 1, total: sure.length });
      }
    } catch {
      setMessage({ text: "Accepting stopped. Check your connection and try again.", bad: true });
    } finally {
      setAccepting(null);
      router.refresh();
    }
  }

  async function upload(files: File[]) {
    setMessage(null);
    const rows: SaleRow[] = [];
    let skipped = 0, otherMoney = 0;
    for (const f of files) {
      const read = readEtsySales(await f.text());
      if (read.error) return setMessage({ text: `${f.name}: ${read.error}`, bad: true });
      skipped += read.skipped;
      for (const r of read.rows) if (r.currency === currency) rows.push(r); else otherMoney++;
    }
    let added = 0, updated = 0, matched = 0;
    setProgress({ done: 0, total: rows.length });
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const res = await importSales(rows.slice(i, i + BATCH));
        if (!res.ok) return setMessage({ text: res.error, bad: true });
        added += res.added; updated += res.updated; matched += res.matched;
        setProgress({ done: Math.min(rows.length, i + BATCH), total: rows.length });
      }
    } catch {
      return setMessage({ text: "The import stopped. Check your connection and upload the file again; nothing is counted twice.", bad: true });
    } finally {
      setProgress(null);
      router.refresh();
    }
    const n = (x: number, one: string) => `${x.toLocaleString("en-US")} ${one}${x === 1 ? "" : "s"}`;
    setMessage({
      text: [
        `${n(added, "new sale")} added`, updated ? `${n(updated, "sale")} already there` : "", matched ? `${n(matched, "listing")} linked by SKU` : "",
        skipped ? `${n(skipped, "row")} could not be read` : "", otherMoney ? `${n(otherMoney, "row")} left out for not being in ${currency}` : "",
      ].filter(Boolean).join(" · "),
    });
  }

  return (
    <div className="stack">
      <div className="card stack">
        <h2>Add Etsy sales</h2>
        <p className="muted small">In Etsy&apos;s Shop Manager open Settings, Options, Download Data, then choose Order Items. Buyer names and addresses stay on your device. Refunds are not marked in this file.</p>
        <FileDrop accept=".csv,text/csv" label="Choose CSV files" hint="Etsy Order Items CSV" onFiles={upload}
          busy={progress ? <FunLoader kind="work" label="Adding sales" done={progress.done} total={progress.total} compact /> : undefined} />
        {message && <p className="small" role={message.bad ? "alert" : "status"} style={message.bad ? { color: "var(--bad)" } : undefined}>{message.text}</p>}
      </div>
      {listings.length > 0 && (
        <div className="card stack">
          <h2>Listings</h2>
          <div className="seg mseg" role="group" aria-label="Listings to show">
            {([["review", "Review"], ["linked", "Linked"], ["ignored", "Ignored"]] as [View, string][]).map(([k, label]) => (
              <button type="button" key={k} className={view === k ? "on" : undefined} aria-pressed={view === k} onClick={() => { setView(k); setAll(false); }}>{label} ({count(k)})</button>
            ))}
          </div>
          {view === "review" && (accepting
            ? <FunLoader kind="work" label="Linking listings" done={accepting.done} total={accepting.total} compact />
            : sure.length > 1 && <button type="button" onClick={acceptSure}>Accept all {sure.length} high-confidence matches</button>)}
          {shown.length === 0 && <p className="muted small">{view === "review" ? "Every listing is dealt with." : "Nothing here yet."}</p>}
          <ul className="mlist">
            {(all ? shown : shown.slice(0, PREVIEW)).map((l) => (
              <Row key={l.id} listing={l} currency={currency} products={products} linked={l.product_id ? byId.get(l.product_id) : undefined}
                recommended={recommended(l)} />
            ))}
          </ul>
          <ShowAll total={shown.length} preview={PREVIEW} noun="listings" open={all} onToggle={() => setAll((x) => !x)} />
        </div>
      )}
    </div>
  );
}

function Row({ listing: l, currency, products, linked, recommended }: { listing: Listing; currency: string; products: PickProduct[]; linked?: PickProduct; recommended?: Recommendation & { product: PickProduct } }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(change: Parameters<typeof setListing>[1]) {
    setBusy(true); setError(null);
    try {
      const res = await setListing(l.id, change);
      if (!res.ok) setError(res.error ?? "That could not be saved."); else { setPicking(false); setQ(""); router.refresh(); }
    } catch {
      setError("That could not be saved. Check your connection and try again.");
    } finally { setBusy(false); }
  }

  const typed = q.trim().toLowerCase();
  const hits = typed ? products.filter((p) => !p.archived && `${p.name} ${p.sku}`.toLowerCase().includes(typed)).slice(0, 20) : [];

  return (
    <li className="mrow">
      <div className="mhead">
        <div className="mtext">
          <b>{l.title || "Untitled listing"}</b>
          <span className="small muted">{[l.variation, l.sku ? `SKU ${l.sku}` : "No SKU"].filter(Boolean).join(" · ")}</span>
        </div>
        <div className="mfig"><b>{money(Number(l.revenue), currency)}</b><span className="small muted">{l.sold.toLocaleString("en-US")} sold</span></div>
      </div>
      {linked && (
        <div className="mact">
          <Link href={`/catalogue/${linked.id}`}><b>{linked.name}</b></Link>
          <Chip>{l.matched_by === "sku" ? "Matched by SKU" : "Chosen by you"}</Chip>
          <label className="mpieces small muted">Pieces per sale
            <input type="number" min={1} max={1000} defaultValue={l.pieces_per_sale} disabled={busy}
              onBlur={(e) => { const v = Number(e.target.value); if (v !== l.pieces_per_sale) save({ pieces: v }); }} />
          </label>
        </div>
      )}
      {recommended && (
        <div className="mact">
          <span className="msug">
            <span className="small muted">Recommended</span> <b>{recommended.product.name}</b> <span className="mono muted small">{recommended.product.sku}</span>
            <Chip tone={recommended.band === "High" ? "good" : recommended.band === "Medium" ? "warn" : "neutral"}>{recommended.band} confidence · {recommended.confidence}%</Chip>
          </span>
          <button type="button" disabled={busy} onClick={() => save({ productId: recommended.id })} aria-label={`Accept ${recommended.product.name}`}>Accept</button>
          <button type="button" className="linkbtn" disabled={busy} onClick={() => save({ productId: null })} aria-label={`Remove the recommendation of ${recommended.product.name}`}>Remove</button>
        </div>
      )}
      <div className="mact">
        {l.ignored ? <button type="button" disabled={busy} onClick={() => save({ ignored: false })}>Review again</button> : (
          <>
            <button type="button" aria-expanded={picking} disabled={busy} onClick={() => setPicking((x) => !x)}>{linked ? "Change product" : "Choose product"}</button>
            {linked
              ? <button type="button" className="linkbtn" disabled={busy} onClick={() => save({ productId: null })}>Unlink</button>
              : <button type="button" className="linkbtn" disabled={busy} onClick={() => save({ ignored: true })}>Ignore</button>}
          </>
        )}
      </div>
      {picking && (
        <div>
          <SearchField value={q} onChange={setQ} placeholder="Search products by name or SKU" />
          {typed && (
            <div className="picklist">
              {hits.length === 0 && <div className="muted small" style={{ padding: 10 }}>No products match. <Link href="/catalogue/new">Create a product</Link></div>}
              {hits.map((p) => <button type="button" className="pick" key={p.id} disabled={busy} onClick={() => save({ productId: p.id })}><span><b>{p.name}</b> <span className="mono muted">{p.sku}</span></span></button>)}
            </div>
          )}
        </div>
      )}
      {error && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
    </li>
  );
}
