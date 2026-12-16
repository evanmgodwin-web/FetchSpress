"use client";

import { Chip, type ChipTone } from "@/components/Chip";
import Link from "next/link";
import { FunLoader } from "@/components/FunLoader";
import { useMemo, useRef, useState } from "react";
import { UnsavedGuard } from "@/components/UnsavedGuard";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { ignoreVariants, importBatch, importImages, loadShopifyFeed, restoreVariants, type ImportResult } from "@/app/(app)/catalogue/import/actions";
import { emptyUndo, saveUndo, undoSize } from "@/lib/importUndo";
import {
  DEFAULT_MAP, SOURCES, SYNC_MAP, TARGETS, buildReview, mapErrors, readShopifyCsv, willImport,
  type Existing, type FeedProduct, type Lookups, type ReviewRow, type SourceKey, type TargetKey,
} from "@/lib/shopifyImport";

const MAX_BYTES = 15 * 1024 * 1024;
const BATCH = 100;
const IMAGE_BATCH = 6;
const SHOW = 300;
type Step = 1 | 2 | 3 | 4;
type Filter = "all" | "new" | "update" | "att";

export function ShopifyImport({ existing, lookups, currency, workspaceId, connectedShop, ignoredCount = 0 }: { existing: Existing[]; lookups: Lookups; currency: string; workspaceId: string; connectedShop?: string | null; ignoredCount?: number }) {
  const { toast } = useToast();
  const [step, setStep] = useState<Step>(1);
  const [feed, setFeed] = useState<FeedProduct[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [map, setMap] = useState<Record<SourceKey, TargetKey>>({ ...DEFAULT_MAP });
  const [variants, setVariants] = useState<"each" | "first">("each");
  const [create, setCreate] = useState(true);
  const [update, setUpdate] = useState(true);
  const [drafts, setDrafts] = useState(false);
  const [excluded, setExcluded] = useState<Record<string, true>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [reading, setReading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [includeIgnored, setIncludeIgnored] = useState(false);
  const [hidden, setHidden] = useState<Record<string, true>>({}); // ignored in this review (until the next load) or for good
  const [restored, setRestored] = useState<Record<string, true>>({});
  const [ignoreFor, setIgnoreFor] = useState<ReviewRow | null>(null);
  const [ignoring, setIgnoring] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; what: string } | null>(null);
  const [images, setImages] = useState<{ added: number; failed: number; undoable: boolean } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const fromStore = feed.some((p) => p.shopifyId !== undefined);
  const errs = mapErrors(map);
  const allRows = useMemo(
    () => (step >= 3 ? buildReview(feed, { map, variants, create, update, drafts }, existing, lookups) : []),
    [step, feed, map, variants, create, update, drafts, existing, lookups],
  );
  const rows = useMemo(() => allRows.filter((r) => !hidden[r.key]), [allRows, hidden]);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const attention = rows.filter((r) => r.status === "err" || r.issues.some((i) => i.level === "warn"));
  const chosen = rows.filter((r) => willImport(r, excluded));
  const shown = rows.filter((r) => filter === "all" || (filter === "new" && r.status === "new") || (filter === "update" && r.status === "update") || (filter === "att" && attention.includes(r)));
  const money = (n: number | null) => (n === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n));

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > MAX_BYTES) { setError("That file is larger than 15 MB. Split it into smaller files."); return; }
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") { setError("Choose the .csv file that Shopify exported."); return; }
    setReading(true);
    await new Promise((r) => setTimeout(r, 50)); // let the loader paint before the file is read
    const text = await file.text();
    const read = readShopifyCsv(text);
    setReading(false);
    if (read.error) { setError(read.error); return; }
    setFeed(read.products);
    setFileName(file.name);
    setStep(2);
  }

  async function sync() {
    setError(""); setSyncing(true);
    try {
      const res = await loadShopifyFeed(includeIgnored);
      if (!res.ok || !res.products) { setError(res.message ?? "The products could not be read from Shopify."); return; }
      setFeed(res.products); setFileName(`Shopify store ${res.shop}`); setNotes(res.notes ?? []); setMap({ ...SYNC_MAP }); setHidden({}); setRestored({}); setStep(2);
    } catch { setError("The connection was interrupted. Try again."); }
    finally { setSyncing(false); }
  }

  const itemOf = (r: ReviewRow) => ({ variantId: r.variantId ?? "", productId: r.productId, title: r.name, sku: r.sku });
  function ignoreNow(r: ReviewRow) { setHidden((h) => ({ ...h, [r.key]: true })); setIgnoreFor(null); toast("Ignored until the next load."); }
  async function ignoreForGood(r: ReviewRow) {
    setIgnoring(true);
    try {
      const res = await ignoreVariants([itemOf(r)]);
      if (!res.ok) { toast(res.message ?? "That could not be saved.", { kind: "error" }); return; }
      setHidden((h) => ({ ...h, [r.key]: true })); setIgnoreFor(null); toast("Ignored. It will not come back in future syncs.");
    } catch { toast("The connection was interrupted.", { kind: "error" }); }
    finally { setIgnoring(false); }
  }
  async function restore(r: ReviewRow) {
    try {
      const res = await restoreVariants([r.variantId ?? ""]);
      if (!res.ok) { toast(res.message ?? "That could not be saved.", { kind: "error" }); return; }
      setRestored((x) => ({ ...x, [r.key]: true })); toast("Restored. It will show up normally in future syncs.");
    } catch { toast("The connection was interrupted.", { kind: "error" }); }
  }

  async function run() {
    const todo = chosen;
    setProgress({ done: 0, total: todo.length, what: "products" });
    const total: ImportResult = { ok: true, created: 0, updated: 0, same: 0, skipped: 0, categories: 0, subcategories: 0, failed: [], createdItems: [], updatedItems: [], newCategoryIds: [], newSubcategoryIds: [] };
    const undo = emptyUndo();
    const idBySku = new Map<string, string>();
    for (let i = 0; i < todo.length; i += BATCH) {
      const slice = todo.slice(i, i + BATCH);
      let res: ImportResult;
      try {
        res = await importBatch({
          create, update,
          rows: slice.map((r) => ({ shopifyVariantId: r.variantId, shopifyProductId: r.productId, sku: r.sku, name: r.name, gtin: r.gtin, msrp: r.msrp, category: r.category, subcategory: r.subcategory })),
        });
      } catch {
        res = { ok: false, message: "The connection was interrupted.", created: 0, updated: 0, same: 0, skipped: 0, categories: 0, subcategories: 0, failed: [], createdItems: [], updatedItems: [], newCategoryIds: [], newSubcategoryIds: [] };
      }
      if (!res.ok && res.message) {
        total.ok = false; total.message = `${res.message} Rows before this point were saved; run the import again to finish. It will not create duplicates.`;
        break;
      }
      total.created += res.created; total.updated += res.updated; total.same += res.same; total.skipped += res.skipped;
      total.categories += res.categories; total.subcategories += res.subcategories; total.failed.push(...res.failed);
      undo.created.push(...res.createdItems); undo.updated.push(...res.updatedItems);
      undo.categories.push(...res.newCategoryIds); undo.subcategories.push(...res.newSubcategoryIds);
      for (const c of res.createdItems) idBySku.set(c.sku.toLowerCase(), c.id);
      setProgress({ done: Math.min(i + BATCH, todo.length), total: todo.length, what: "products" });
    }

    // pictures come after the products, a few at a time, because each one is downloaded from Shopify
    let added = 0, imageFailed = 0;
    const withImage = total.ok ? todo.filter((r) => r.image).map((r) => ({ productId: idBySku.get(r.sku.toLowerCase()) ?? r.existingId ?? "", sku: r.sku, url: r.image })).filter((r) => r.productId) : [];
    for (let i = 0; i < withImage.length; i += IMAGE_BATCH) {
      setProgress({ done: i, total: withImage.length, what: "pictures" });
      try {
        const res = await importImages({ items: withImage.slice(i, i + IMAGE_BATCH) });
        added += res.added.length; imageFailed += res.failed.length; undo.images.push(...res.added);
      } catch { imageFailed += Math.min(IMAGE_BATCH, withImage.length - i); }
    }
    setImages({ added, failed: imageFailed, undoable: undoSize(undo) > 0 && saveUndo(workspaceId, undo) });
    setResult(total);
    setProgress(null);
    setStep(4);
  }

  function again() {
    setStep(1); setFeed([]); setFileName(""); setNotes([]); setHidden({}); setRestored({}); setMap({ ...DEFAULT_MAP }); setExcluded({}); setFilter("all"); setResult(null); setImages(null); setError("");
    if (input.current) input.current.value = "";
  }

  const steps = ["Upload", "Map fields", "Review", "Done"];
  const example = (k: SourceKey): string => {
    const p = feed[0]; const v = p?.variants[0];
    if (!p || !v) return "";
    return ({ title: p.title, sku: v.sku, barcode: v.barcode, price: v.price, vendor: p.vendor, type: p.type, image: v.image || p.image, collection: p.collection ?? "" } as Record<SourceKey, string>)[k];
  };

  return (
    <>
      {/* A file is loaded (or the import is running) but nothing has been imported yet (decision 140). */}
      <UnsavedGuard dirty={(step >= 2 && step <= 3) || !!progress} />
      <ol className="isteps" aria-label="Import steps">
        {steps.map((t, i) => (
          <li key={t} aria-current={i + 1 === step ? "step" : undefined} className={i + 1 < step ? "past" : ""}>
            <span>{i + 1 < step ? "✓" : i + 1}</span>{t}
          </li>
        ))}
      </ol>

      {step === 1 && connectedShop && (
        <section className="card istep">
          <h3>Sync from your Shopify store</h3>
          <p className="muted">Reads the products straight from <b>{connectedShop}</b>, then takes you through the same mapping and review as a file. Nothing is saved until you confirm, and nothing in Shopify is changed.</p>
          {error && <div className="errs" role="alert">{error}</div>}
          {syncing && <FunLoader kind="import" label="Reading your Shopify store…" compact />}
          {ignoredCount > 0 && (
            <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={includeIgnored} onChange={(e) => setIncludeIgnored(e.target.checked)} /><span>Include products I ignored before <span className="muted small">({ignoredCount} ignored; they are marked in the review and can be restored there)</span></span></label>
          )}
          <div><button type="button" className="btn primary" disabled={syncing} onClick={() => void sync()}>Sync now</button></div>
        </section>
      )}

      {step === 1 && (
        <section className="card istep">
          <h3>{connectedShop ? "Or upload a products file" : "Upload your Shopify products file"}</h3>
          <p className="muted">The file stays in your browser until you confirm the import. Nothing in Shopify is changed, and no store password is needed.</p>
          <details className="ihelp" open>
            <summary>How to get the file from Shopify</summary>
            <ol className="small ihow">
              <li>Sign in to your Shopify admin and click <b>Products</b> in the left menu.</li>
              <li>Click <b>Export</b> (top right, next to Import).</li>
              <li>Choose <b>All products</b> so nothing is left out. If you have a filter or search active, the export may include only what you can see.</li>
              <li>Under <b>Export as</b>, choose <b>CSV for Excel, Numbers, or other spreadsheet programs</b>.</li>
              <li>Click <b>Export products</b>. A small store downloads the file straight away. For a larger store Shopify emails the file to the store's email address, so open that email and download the .csv.</li>
              <li>Come back here and upload that file.</li>
            </ol>
            <p className="small muted" style={{ margin: "6px 0 0" }}><b>Tip:</b> upload the file exactly as Shopify gave it. If you open and re-save it in Excel, long barcode numbers can be turned into scientific notation (1.23E+12), which breaks the barcode match.</p>
          </details>
          {error && <div className="errs" role="alert">{error}</div>}
          {reading && <FunLoader kind="import" label="Reading your file…" compact />}
          <div>
            <input ref={input} disabled={reading} type="file" accept=".csv,text/csv" aria-label="Shopify products CSV file" onChange={(e) => void pick(e.target.files?.[0])} />
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="card istep">
          <div className="conn small"><span className="dot" />{/^Shopify store /.test(fileName) ? "" : "File "}<b>{fileName}</b> · {feed.length} product{feed.length === 1 ? "" : "s"} found</div>
          {notes.map((n) => <div key={n} className="errs" role="status">{n}</div>)}
          <h3>Map fields</h3>
          <p className="muted">Choose where each Shopify field goes. The defaults suit most stores.</p>
          <div className="tw">
            <table className="mapt">
              <thead><tr><th>Shopify field</th><th>Example</th><th>Our field</th></tr></thead>
              <tbody>
                {SOURCES.filter((s) => s.key !== "collection" || fromStore).map((s) => (
                  <tr key={s.key}>
                    <td><b>{s.label}</b></td>
                    <td className="mono small muted">{example(s.key) || "—"}</td>
                    <td>
                      <select value={map[s.key]} aria-label={`Our field for ${s.label}`} onChange={(e) => setMap({ ...map, [s.key]: e.target.value as TargetKey })}>
                        {TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
                {!fromStore && <tr aria-disabled="true">
                  <td><b>Collections</b></td>
                  <td className="mono small muted">Not in the CSV file</td>
                  <td>
                    <select disabled aria-label="Our field for Collections" aria-describedby="collections-note" value="category" onChange={() => undefined}>
                      <option value="category">Category</option>
                    </select>
                  </td>
                </tr>}
              </tbody>
            </table>
          </div>
          {fromStore ? (
            <p className="small muted notes-i"><b>Collections → Category:</b> each product is placed in the first collection it belongs to (Shopify's automatic “Home page” collection is skipped). Products in no collection get no category from this field. Vendor is set to “Do not import” so Category is not filled twice; change either one if you prefer.</p>
          ) : (
          <p id="collections-note" className="small muted notes-i">
            <b>Collections → Category</b> is only available when you import through a direct Shopify connection. Shopify leaves collections out of its product CSV export, so this is a limit of the file, not of FetchSpress. With the connection, each product is placed in the first collection it belongs to, and you can change it before importing.
          </p>
          )}
          {errs.length > 0 && <div className="errs" role="alert">{errs.join(" ")}</div>}
          <fieldset className="opts">
            <legend>Variants</legend>
            <label className="row" style={{ gap: 8 }}><input type="radio" name="vm" checked={variants === "each"} onChange={() => setVariants("each")} /><span>Import every variant as its own product <span className="muted small">(recommended: each SKU is tracked separately)</span></span></label>
            <label className="row" style={{ gap: 8 }}><input type="radio" name="vm" checked={variants === "first"} onChange={() => setVariants("first")} /><span>Import only the first variant of each product</span></label>
          </fieldset>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} /><span>Create missing categories and subcategories</span></label>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} /><span>Update products already in the catalogue <span className="muted small">(matched by SKU; never blanks out a value you already have)</span></span></label>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} /><span>Include draft and archived Shopify products</span></label>
          <div className="small muted notes-i"><b>Not imported automatically:</b> dimensions (Shopify has no standard size field), cost per item (shown in the review as a suggestion, since a cost belongs to a supplier), and images.</div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <button type="button" onClick={again}>Choose another file</button>
            <button type="button" className="primary" disabled={errs.length > 0} onClick={() => { setExcluded({}); setFilter("all"); setStep(3); }}>Review import</button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="card istep">
          <h3>Review before importing</h3>
          <p className="muted">Nothing is saved until you press Import. Rows with errors are skipped.</p>
          <div className="istats">
            <div><b>{count("new")}</b><span>New</span></div>
            <div><b>{count("update")}</b><span>Updated</span></div>
            <div><b>{count("same")}</b><span>Unchanged</span></div>
            <div className={count("err") ? "bad" : ""}><b>{count("err")}</b><span>Skipped (errors)</span></div>
          </div>
          <div className="chips scroll" role="group" aria-label="Show">
            {([["all", `All ${rows.length}`], ["new", "New"], ["update", "Updated"], ["att", `Needs attention ${attention.length}`]] as [Filter, string][]).map(([k, l]) => (
              <button key={k} type="button" className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          <div className="tw">
            <table className="impt">
              <thead><tr><th><span className="sr">Include</span></th><th>Product</th><th>SKU</th><th>Result</th><th className="num">MSRP</th><th className="num">Suggested cost</th><th>Notes</th>{fromStore && <th><span className="sr">Ignore</span></th>}</tr></thead>
              <tbody>
                {shown.slice(0, SHOW).map((x) => {
                  const canInclude = x.status === "new" || x.status === "update";
                  const tag = ({ new: ["New", "good"], update: ["Update", "info"], same: ["Unchanged", "neutral"], err: ["Skipped", "bad"], skip: ["Skipped", "neutral"] } as Record<string, [string, ChipTone]>)[x.status];
                  return (
                    <tr key={x.key} className={x.status === "err" ? "rerr" : ""}>
                      <td>{canInclude && (
                        <input type="checkbox" checked={!excluded[x.key]} aria-label={`Include ${x.sku || x.name}`}
                          onChange={(e) => { const n = { ...excluded }; if (e.target.checked) delete n[x.key]; else n[x.key] = true; setExcluded(n); }} />
                      )}</td>
                      <td><b>{x.name || "(no name)"}</b>{x.category && <span className="muted small"> {x.category}{x.subcategory ? " · " + x.subcategory : ""}</span>}</td>
                      <td className="mono small">{x.sku || "—"}</td>
                      <td><Chip tone={tag[1]}>{tag[0]}</Chip>{x.status === "update" && <span className="small muted"> {x.changes.join(", ")}</span>}</td>
                      <td className="num">{money(x.msrp)}</td>
                      <td className="num muted">{x.cost ? money(Number(x.cost)) : "—"}</td>
                      <td className="small">{x.issues.map((i, n) => <div key={n} className={`iss ${i.level}`}>{i.text}</div>)}</td>
                      {fromStore && (
                        <td className="small">
                          {x.ignored && !restored[x.key]
                            ? <><Chip tone="neutral">Ignored</Chip> <button type="button" className="linkbtn" onClick={() => void restore(x)}>Restore</button></>
                            : x.status === "new" && x.variantId ? <button type="button" className="linkbtn" onClick={() => setIgnoreFor(x)}>Ignore</button> : null}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {shown.length === 0 && <tr><td colSpan={fromStore ? 8 : 7} className="muted">Nothing in this view.</td></tr>}
              </tbody>
            </table>
          </div>
          {shown.length > SHOW && <p className="small muted">Showing the first {SHOW} of {shown.length} rows. All of them are still imported.</p>}
          {progress && <FunLoader kind="import" label={`Importing ${progress.what}`} done={progress.done} total={progress.total} />}
          <div className="row" style={{ justifyContent: "space-between" }}>
            <button type="button" disabled={!!progress} onClick={() => setStep(2)}>Back</button>
            <button type="button" className="primary" disabled={chosen.length === 0 || !!progress} onClick={() => void run()}>
              {progress ? "Importing…" : `Import ${chosen.length} product${chosen.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </section>
      )}

      <ConfirmDialog open={ignoreFor !== null} heading="Ignore this product?" confirmLabel="Ignore permanently" busy={ignoring}
        onConfirm={() => { if (ignoreFor) void ignoreForGood(ignoreFor); }} onCancel={() => { if (!ignoring) setIgnoreFor(null); }}>
        <p className="muted" style={{ marginTop: 0 }}><b>{ignoreFor?.name}</b>{ignoreFor?.sku ? ` (${ignoreFor.sku})` : ""} will not be imported now.</p>
        <p className="muted small">“Ignore permanently” leaves it out of every future sync until you restore it (tick “Include products I ignored before” on the Sync card). Or skip it only for this review and see it again the next time you sync.</p>
        <button type="button" disabled={ignoring} onClick={() => { if (ignoreFor) ignoreNow(ignoreFor); }}>Ignore until next load</button>
      </ConfirmDialog>

      {step === 4 && result && (
        <section className="card istep idone">
          <div className="bigicon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></div>
          <h3>{result.ok && result.failed.length === 0 ? "Import complete" : "Import finished with problems"}</h3>
          <p className="muted">
            {result.created} created, {result.updated} updated, {result.same} unchanged, {result.skipped + rows.filter((r) => r.status === "err" || r.status === "skip").length} skipped
            {result.categories + result.subcategories > 0 && `. Also created ${result.categories} categor${result.categories === 1 ? "y" : "ies"} and ${result.subcategories} subcategor${result.subcategories === 1 ? "y" : "ies"}`}.
          </p>
          {images && images.added + images.failed > 0 && (
            <p className="muted">{images.added} picture{images.added === 1 ? "" : "s"} added{images.failed > 0 && `, ${images.failed} could not be downloaded (those products were still imported)`}.</p>
          )}
          {result.message && <div className="errs" role="alert">{result.message}</div>}
          {result.failed.length > 0 && (
            <div className="errs" role="alert">
              <b>{result.failed.length} row{result.failed.length === 1 ? "" : "s"} could not be saved:</b>
              <ul>{result.failed.slice(0, 20).map((f) => <li key={f.sku}>{f.sku}: {f.message}</li>)}</ul>
            </div>
          )}
          <p className="small muted">Run it again any time. Products are matched by their Shopify link and then by SKU, so nothing is duplicated.{images?.undoable && " Not what you wanted? Open the product list and choose Undo import."}</p>
          <div className="row"><Link className="btn primary" href="/catalogue">View catalogue</Link><button type="button" onClick={again}>Import another file</button></div>
        </section>
      )}
    </>
  );
}
