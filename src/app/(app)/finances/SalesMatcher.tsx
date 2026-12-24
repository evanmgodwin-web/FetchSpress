"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Chip } from "@/components/Chip";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FileDrop } from "@/components/FileDrop";
import { FunLoader } from "@/components/FunLoader";
import { SearchField } from "@/components/SearchField";
import { ShowAll } from "@/components/ShowAll";
import { UnsavedGuard } from "@/components/UnsavedGuard";
import { readEtsySales, type SaleRow } from "@/lib/etsySales";
import { money } from "@/lib/format";
import { matcher, type MatchProduct, type Recommendation } from "@/lib/listingMatch";
import { applyChange, draftListings, listingKey, mergeRows, type Choice, type Listing, type ListingChange } from "@/lib/salesDraft";
import { importSales, saveChoices, setListing } from "./sales-actions";

export type { Listing };
export type PickProduct = MatchProduct & { archived: boolean };

const PREVIEW = 25;
const BATCH = 500;
type View = "review" | "linked" | "ignored";
const viewOf = (l: Listing): View => (l.ignored ? "ignored" : l.product_id ? "linked" : "review");

export function SalesMatcher({ listings: saved, products, currency }: { listings: Listing[]; products: PickProduct[]; currency: string }) {
  const router = useRouter();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  // An uploaded file waits here, unsaved, until Save import (decision 286).
  const [draft, setDraft] = useState<{ rows: SaleRow[]; choices: Record<string, Choice>; note: string } | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const listings = useMemo(() => (draft ? draftListings(draft.rows, saved, products, draft.choices) : saved), [draft, saved, products]);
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
  const sure = listings.flatMap((l) => { const r = recommended(l); return r?.band === "High" ? [{ listing: l, productId: r.id }] : []; });
  const n = (x: number, one: string) => `${x.toLocaleString("en-US")} ${one}${x === 1 ? "" : "s"}`;

  /** Holds the change while a file is unsaved; otherwise saves it at once. Returns a message when it could not. */
  async function change(l: Listing, c: ListingChange): Promise<string | null> {
    if (draft) {
      setDraft((d) => d && { ...d, choices: { ...d.choices, [listingKey(l)]: applyChange(l, c) } });
      return null;
    }
    try {
      const res = await setListing(l.id, c);
      if (!res.ok) return res.error ?? "That could not be saved.";
      router.refresh();
      return null;
    } catch {
      return "That could not be saved. Check your connection and try again.";
    }
  }

  async function acceptSure() {
    setMessage(null);
    if (draft) {
      const picked = Object.fromEntries(sure.map((s) => [listingKey(s.listing), applyChange(s.listing, { productId: s.productId })]));
      setDraft((d) => d && { ...d, choices: { ...d.choices, ...picked } });
      return;
    }
    for (const s of sure) {
      const error = await change(s.listing, { productId: s.productId });
      if (error) return setMessage({ text: error, bad: true });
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
    const note = [skipped ? `${n(skipped, "row")} could not be read` : "", otherMoney ? `${n(otherMoney, "row")} left out for not being in ${currency}` : ""].filter(Boolean).join(" · ");
    if (rows.length === 0) return setMessage({ text: note || "That file has no sales in it.", bad: true });
    setDraft((d) => ({ rows: mergeRows(d?.rows ?? [], rows), choices: d?.choices ?? {}, note }));
    setView("review"); setAll(false);
  }

  async function saveImport() {
    if (!draft) return;
    setMessage(null);
    const { rows, choices } = draft;
    let added = 0, updated = 0;
    setProgress({ done: 0, total: rows.length });
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const res = await importSales(rows.slice(i, i + BATCH));
        if (!res.ok) return setMessage({ text: res.error, bad: true });
        added += res.added; updated += res.updated;
        setProgress({ done: Math.min(rows.length, i + BATCH), total: rows.length });
      }
      const list = Object.entries(choices).map(([key, c]) => ({ key, ...c }));
      for (let i = 0; i < list.length; i += BATCH) {
        const res = await saveChoices(list.slice(i, i + BATCH));
        if (!res.ok) return setMessage({ text: res.error ?? "Your choices could not be saved. Save the import again.", bad: true });
      }
      setDraft(null);
      setMessage({ text: [`${n(added, "new sale")} saved`, updated ? `${n(updated, "sale")} already there` : ""].filter(Boolean).join(" · ") });
      router.refresh();
    } catch {
      setMessage({ text: "Saving stopped. Check your connection and save again; nothing is counted twice.", bad: true });
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="stack">
      <UnsavedGuard dirty={!!draft} />
      <div className="card stack">
        <h2>Add Etsy sales</h2>
        <p className="muted small">In Etsy&apos;s Shop Manager open Settings, Options, Download Data, then choose Order Items. Buyer names and addresses stay on your device. Refunds are not marked in this file.</p>
        <FileDrop accept=".csv,text/csv" label="Choose CSV files" hint="Etsy Order Items CSV" onFiles={upload}
          busy={progress ? <FunLoader kind="work" label="Saving sales" done={progress.done} total={progress.total} compact /> : undefined} />
        {message && <p className="small" role={message.bad ? "alert" : "status"} style={message.bad ? { color: "var(--bad)" } : undefined}>{message.text}</p>}
      </div>
      {draft && (
        <div className="card salesbar">
          <div>
            <b>Not saved yet</b>
            <p className="muted small">{n(draft.rows.length, "sale")} across {n(listings.length, "listing")}. {count("review") ? `${count("review")} still to review; you can save and finish those later.` : "Every listing is dealt with."}{draft.note ? ` ${draft.note}.` : ""}</p>
          </div>
          <div className="row">
            <button type="button" disabled={!!progress} onClick={() => setDiscarding(true)}>Discard</button>
            <button type="button" className="primary" disabled={!!progress} onClick={saveImport}>{progress ? `Saving ${progress.done} of ${progress.total}` : "Save import"}</button>
          </div>
        </div>
      )}
      <ConfirmDialog open={discarding} heading="Discard this import?" confirmLabel="Discard" danger onCancel={() => setDiscarding(false)} onConfirm={() => { setDiscarding(false); setDraft(null); setMessage(null); }}>
        <p className="muted">The uploaded sales and the choices you made for them will not be saved.</p>
      </ConfirmDialog>
      {listings.length > 0 && (
        <div className="card stack">
          <h2>Listings</h2>
          <div className="seg mseg" role="group" aria-label="Listings to show">
            {([["review", "Review"], ["linked", "Linked"], ["ignored", "Ignored"]] as [View, string][]).map(([k, label]) => (
              <button type="button" key={k} className={view === k ? "on" : undefined} aria-pressed={view === k} onClick={() => { setView(k); setAll(false); }}>{label} ({count(k)})</button>
            ))}
          </div>
          {view === "review" && sure.length > 1 && <button type="button" disabled={!!progress} onClick={acceptSure}>Accept all {sure.length} high-confidence matches</button>}
          {shown.length === 0 && <p className="muted small">{view === "review" ? "Every listing is dealt with." : "Nothing here yet."}</p>}
          <ul className="mlist">
            {(all ? shown : shown.slice(0, PREVIEW)).map((l) => (
              <Row key={listingKey(l)} listing={l} onChange={(c) => change(l, c)} locked={!!progress} currency={currency} products={products} linked={l.product_id ? byId.get(l.product_id) : undefined}
                recommended={recommended(l)} />
            ))}
          </ul>
          <ShowAll total={shown.length} preview={PREVIEW} noun="listings" open={all} onToggle={() => setAll((x) => !x)} />
        </div>
      )}
    </div>
  );
}

function Row({ listing: l, onChange, locked, currency, products, linked, recommended }: { listing: Listing; onChange: (c: ListingChange) => Promise<string | null>; locked: boolean; currency: string; products: PickProduct[]; linked?: PickProduct; recommended?: Recommendation & { product: PickProduct } }) {
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(c: ListingChange) {
    setBusy(true); setError(null);
    const failed = await onChange(c);
    setBusy(false);
    if (failed) setError(failed); else { setPicking(false); setQ(""); }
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
            <input type="number" min={1} max={1000} defaultValue={l.pieces_per_sale} disabled={busy || locked}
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
          <button type="button" disabled={busy || locked} onClick={() => save({ productId: recommended.id })} aria-label={`Accept ${recommended.product.name}`}>Accept</button>
          <button type="button" className="linkbtn" disabled={busy || locked} onClick={() => save({ productId: null })} aria-label={`Remove the recommendation of ${recommended.product.name}`}>Remove</button>
        </div>
      )}
      <div className="mact">
        {l.ignored ? <button type="button" disabled={busy || locked} onClick={() => save({ ignored: false })}>Review again</button> : (
          <>
            <button type="button" aria-expanded={picking} disabled={busy || locked} onClick={() => setPicking((x) => !x)}>{linked ? "Change product" : "Choose product"}</button>
            {linked
              ? <button type="button" className="linkbtn" disabled={busy || locked} onClick={() => save({ productId: null })}>Unlink</button>
              : <button type="button" className="linkbtn" disabled={busy || locked} onClick={() => save({ ignored: true })}>Ignore</button>}
          </>
        )}
      </div>
      {picking && (
        <div>
          <SearchField value={q} onChange={setQ} placeholder="Search products by name or SKU" />
          {typed && (
            <div className="picklist">
              {hits.length === 0 && <div className="muted small" style={{ padding: 10 }}>No products match. <Link href="/catalogue/new">Create a product</Link></div>}
              {hits.map((p) => <button type="button" className="pick" key={p.id} disabled={busy || locked} onClick={() => save({ productId: p.id })}><span><b>{p.name}</b> <span className="mono muted">{p.sku}</span></span></button>)}
            </div>
          )}
        </div>
      )}
      {error && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
    </li>
  );
}
