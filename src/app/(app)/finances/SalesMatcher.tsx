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
import { similarListings, type Similar } from "@/lib/listingSimilar";
import { applyChange, draftListings, listingKey, mergeRows, type Choice, type Listing, type ListingChange } from "@/lib/salesDraft";
import { importSales, saveChoices, setListing, setListings } from "./sales-actions";

export type { Listing };
export type PickProduct = MatchProduct & { archived: boolean };

const PREVIEW = 25;
const BATCH = 500;
type View = "review" | "linked" | "ignored";
type Prompt = { source: Listing; before: Choice; product: PickProduct; at: number; items: Similar<Listing>[]; ticked: Set<string> };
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
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<PickProduct | null>(null);
  const [working, setWorking] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const reset = () => { setAll(false); setPicked(new Set()); setTarget(null); setPrompt(null); };

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const suggest = useMemo(() => matcher(products.filter((p) => !p.archived)), [products]);
  const typed = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = (l: Listing) => `${l.title} ${l.variation} ${l.sku} ${l.product_id ? byId.get(l.product_id)?.name ?? "" : ""}`.toLowerCase();
  const shown = listings.filter((l) => viewOf(l) === view && typed.every((w) => text(l).includes(w))).sort((a, b) => Number(b.revenue) - Number(a.revenue));
  // Only what the list is showing can be selected, so a search never leaves hidden listings in a bulk change.
  const selected = shown.filter((l) => picked.has(listingKey(l)));
  const sum = (list: Listing[]) => list.reduce((t, l) => t + Number(l.revenue), 0);
  // Progress counts money, so the listings that earn the most move it the most (decision 290). Ignored ones are not sales to match.
  const tracked = listings.filter((l) => !l.ignored);
  const total = sum(tracked), matched = sum(tracked.filter((l) => l.product_id));
  const pct = total > 0 ? Math.floor((matched / total) * 100) : 0;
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

  /** One change for several listings: held while a file is unsaved, else saved in one request. */
  async function changeMany(list: Listing[], c: ListingChange): Promise<boolean> {
    setMessage(null);
    if (draft) {
      const next = Object.fromEntries(list.map((l) => [listingKey(l), applyChange(l, c)]));
      setDraft((d) => d && { ...d, choices: { ...d.choices, ...next } });
      return true;
    }
    setWorking(true);
    try {
      const res = await setListings(list.map((l) => l.id), c);
      if (!res.ok) { setMessage({ text: res.error ?? "That could not be saved.", bad: true }); return false; }
      router.refresh();
      return true;
    } catch {
      setMessage({ text: "That could not be saved. Check your connection and try again.", bad: true });
      return false;
    } finally {
      setWorking(false);
    }
  }

  async function bulk(c: ListingChange) {
    if (await changeMany(selected, c)) { setPicked(new Set()); setTarget(null); setPrompt(null); }
  }

  /** A change from one row; a manual match then offers the listings that look like it. */
  async function changeOne(l: Listing, c: ListingChange, at: number) {
    const before: Choice = { product_id: l.product_id, pieces_per_sale: l.pieces_per_sale, ignored: l.ignored, matched_by: l.matched_by };
    const failed = await change(l, c);
    if (failed) return failed;
    const product = c.productId ? byId.get(c.productId) : undefined;
    if (!product || view !== "review") { setPrompt(null); return null; }
    const others = listings.filter((o) => listingKey(o) !== listingKey(l) && viewOf(o) === "review" && o.matched_by !== "you");
    const items = similarListings(l, others, product, products.filter((p) => !p.archived).map((p) => p.name), suggest);
    setPrompt(items.length ? { source: l, before, product, at, items, ticked: new Set(items.filter((i) => i.ticked).map((i) => listingKey(i.listing))) } : null);
    return null;
  }

  async function undo() {
    if (!prompt) return;
    const key = listingKey(prompt.source);
    if (draft) setDraft((d) => d && { ...d, choices: { ...d.choices, [key]: prompt.before } });
    else {
      setWorking(true);
      const res = await saveChoices([{ key, ...prompt.before }]).catch(() => ({ ok: false }));
      setWorking(false);
      if (!res.ok) return setMessage({ text: "That could not be undone.", bad: true });
      router.refresh();
    }
    setPrompt(null);
  }

  async function matchSimilar() {
    if (!prompt) return;
    const list = prompt.items.map((i) => i.listing).filter((l) => prompt.ticked.has(listingKey(l)));
    if (await changeMany(list, { productId: prompt.product.id })) setPrompt(null);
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
    setView("review"); setQuery(""); reset();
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
      setDraft(null); reset();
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
      {draft && selected.length === 0 && (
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
      <ConfirmDialog open={discarding} heading="Discard this import?" confirmLabel="Discard" danger onCancel={() => setDiscarding(false)} onConfirm={() => { setDiscarding(false); setDraft(null); setMessage(null); reset(); }}>
        <p className="muted">The uploaded sales and the choices you made for them will not be saved.</p>
      </ConfirmDialog>
      {listings.length > 0 && (
        <div className="card stack">
          <h2>Listings</h2>
          <div>
            <div className="mprog small"><b>{pct}% of sales matched</b><span className="muted">{money(matched, currency)} of {money(total, currency)} · {count("linked") + count("ignored")} of {n(listings.length, "listing")} done</span></div>
            <div className="mbar" role="img" aria-label={`${pct}% of sales matched`}><i style={{ width: `${pct}%` }} /></div>
          </div>
          <div className="seg mseg" role="group" aria-label="Listings to show">
            {([["review", "Review"], ["linked", "Linked"], ["ignored", "Ignored"]] as [View, string][]).map(([k, label]) => (
              <button type="button" key={k} className={view === k ? "on" : undefined} aria-pressed={view === k} onClick={() => { setView(k); reset(); }}>{label} ({count(k)})</button>
            ))}
          </div>
          <SearchField value={query} onChange={(v) => { setQuery(v); setAll(false); setPrompt(null); }} placeholder="Search listings by title, option, SKU or product" />
          {view === "review" && !typed.length && sure.length > 1 && <button type="button" disabled={!!progress || working} onClick={acceptSure}>Accept all {sure.length} high-confidence matches</button>}
          {shown.length > 0 && (
            <label className="mall small">
              <input type="checkbox" checked={selected.length === shown.length} ref={(el) => { if (el) el.indeterminate = selected.length > 0 && selected.length < shown.length; }}
                onChange={(e) => setPicked(e.target.checked ? new Set(shown.map(listingKey)) : new Set())} />
              {selected.length ? `${selected.length} of ${shown.length} selected` : `Select all ${shown.length}${typed.length ? " matching" : ""}`}
            </label>
          )}
          {shown.length === 0 && !prompt && <p className="muted small">{typed.length ? "No listings match that search." : view === "review" ? "Every listing is dealt with." : "Nothing here yet."}</p>}
          <ul className="mlist">
            {(() => {
              const rows = (all ? shown : shown.slice(0, PREVIEW)).map((l) => {
                const key = listingKey(l);
                return (
                  <Row key={key} listing={l} onChange={(c) => changeOne(l, c, shown.indexOf(l))} locked={!!progress || working} currency={currency} products={products} linked={l.product_id ? byId.get(l.product_id) : undefined}
                    recommended={recommended(l)} checked={picked.has(key)} onCheck={(on) => setPicked((p) => { const x = new Set(p); if (on) x.add(key); else x.delete(key); return x; })} />
                );
              });
              // The offer sits where the matched listing was, so it is in view.
              if (prompt && view === "review") rows.splice(Math.min(prompt.at, rows.length), 0, (
                <li className="msim" key="similar">
                  <div className="msimtop">
                    <span className="small">Matched <b>{prompt.source.title}</b> to <b>{prompt.product.name}</b></span>
                    <button type="button" className="linkbtn" disabled={working} onClick={undo}>Undo</button>
                  </div>
                  <div><b>{n(prompt.items.length, "more listing")} {prompt.items.length === 1 ? "looks" : "look"} like this one. Match {prompt.items.length === 1 ? "it" : "them"} too?</b><div className="muted small">Untick any that are a different product.</div></div>
                  {prompt.items.map(({ listing, why }) => {
                    const key = listingKey(listing);
                    return (
                      <label className="msimrow" key={key}>
                        <input type="checkbox" checked={prompt.ticked.has(key)} onChange={(e) => setPrompt((p) => { if (!p) return p; const ticked = new Set(p.ticked); if (e.target.checked) ticked.add(key); else ticked.delete(key); return { ...p, ticked }; })} />
                        <span className="mtext"><b>{listing.title || "Untitled listing"}</b><span className="small muted">{[listing.variation, `${listing.sold.toLocaleString("en-US")} sold`, why].filter(Boolean).join(" · ")}</span></span>
                        <b>{money(Number(listing.revenue), currency)}</b>
                      </label>
                    );
                  })}
                  <div className="row msimact">
                    <button type="button" disabled={working} onClick={() => setPrompt(null)}>Not now</button>
                    <button type="button" className="primary" disabled={working || prompt.ticked.size === 0} onClick={matchSimilar}>Match {n(prompt.ticked.size, "listing")}</button>
                  </div>
                </li>
              ));
              return rows;
            })()}
          </ul>
          <ShowAll total={shown.length} preview={PREVIEW} noun="listings" open={all} onToggle={() => setAll((x) => !x)} />
          {selected.length > 0 && (
            <div className="mbulk" role="group" aria-label="Change the selected listings">
              <b>{selected.length} selected · {money(sum(selected), currency)}</b>
              {view !== "ignored" && (
                <>
                  <div className="mbulkpick">
                    {target
                      ? <button type="button" disabled={working} onClick={() => setTarget(null)} aria-label={`Product: ${target.name}. Choose another`}>{target.name} ▾</button>
                      : <ProductSearch products={products} disabled={working} onPick={setTarget} />}
                  </div>
                  <button type="button" className="primary" disabled={!target || working || !!progress} onClick={() => target && bulk({ productId: target.id })}>Assign to {selected.length}</button>
                </>
              )}
              {view === "review" && <button type="button" disabled={working || !!progress} onClick={() => bulk({ ignored: true })}>Ignore</button>}
              {view === "linked" && <button type="button" disabled={working || !!progress} onClick={() => bulk({ productId: null })}>Unlink</button>}
              {view === "ignored" && <button type="button" className="primary" disabled={working || !!progress} onClick={() => bulk({ ignored: false })}>Review again</button>}
              <button type="button" className="linkbtn" disabled={working} onClick={() => { setPicked(new Set()); setTarget(null); }}>Clear</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Search the catalogue and pick one product, for a single listing or for the selected ones. */
function ProductSearch({ products, disabled, onPick }: { products: PickProduct[]; disabled: boolean; onPick: (p: PickProduct) => void }) {
  const [q, setQ] = useState("");
  const typed = q.trim().toLowerCase();
  const hits = typed ? products.filter((p) => !p.archived && `${p.name} ${p.sku}`.toLowerCase().includes(typed)).slice(0, 20) : [];
  return (
    <div>
      <SearchField value={q} onChange={setQ} placeholder="Search products by name or SKU" />
      {typed && (
        <div className="picklist">
          {hits.length === 0 && <div className="muted small" style={{ padding: 10 }}>No products match. <Link href="/catalogue/new">Create a product</Link></div>}
          {hits.map((p) => <button type="button" className="pick" key={p.id} disabled={disabled} onClick={() => { setQ(""); onPick(p); }}><span><b>{p.name}</b> <span className="mono muted">{p.sku}</span></span></button>)}
        </div>
      )}
    </div>
  );
}

function Row({ listing: l, onChange, locked, currency, products, linked, recommended, checked, onCheck }: { listing: Listing; checked: boolean; onCheck: (on: boolean) => void; onChange: (c: ListingChange) => Promise<string | null>; locked: boolean; currency: string; products: PickProduct[]; linked?: PickProduct; recommended?: Recommendation & { product: PickProduct } }) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(c: ListingChange) {
    setBusy(true); setError(null);
    const failed = await onChange(c);
    setBusy(false);
    if (failed) setError(failed); else setPicking(false);
  }

  return (
    <li className="mrow msel">
      <input type="checkbox" className="mcheck" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${l.title || "untitled listing"}`} />
      <div className="mbody">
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
      {picking && <ProductSearch products={products} disabled={busy || locked} onPick={(p) => save({ productId: p.id })} />}
      {error && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
      </div>
    </li>
  );
}
