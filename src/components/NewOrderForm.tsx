"use client";

import { fmtCost } from "@/lib/costInput";
import { CostInput } from "@/components/CostInput";
import { DatePicker } from "@/components/DatePicker";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UnsavedGuard, navigateAfterSave } from "@/components/UnsavedGuard";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { createOrderDraft } from "@/app/(app)/orders/actions";
import { addOrderDocument } from "@/app/(app)/orders/document-actions";
import { productThumbnails } from "@/app/(app)/orders/thumb-actions";
import { Avatar } from "@/components/Avatar";
import { FieldError } from "@/components/FieldError";
import { FunLoader } from "@/components/FunLoader";
import { SearchField } from "@/components/SearchField";
import { DOCUMENT_TYPES, DOC_ACCEPT, MAX_FILE_BYTES, docMimeType, storagePath } from "@/lib/files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { addBizDays } from "@/lib/forecast";
import { subtotalCents } from "@/lib/totals";
import { searchOrderProducts, supplierPrices } from "@/app/(app)/orders/product-search-actions";
import { addPickedLines, costPrompt, parseCost, parseQty, type DraftLine, type OrderHit } from "@/lib/orderDraft";

type Supplier = { id: string; name: string; default_production_days: number | null };
type Props = {
  workspaceId: string; currency: string; today: string;
  suppliers: Supplier[];
  statuses: { value: string; label: string }[];
  /** Set when the order is started from a product: that product is already a line, and its supplier (if it has one) is already chosen. */
  start?: { product: { id: string; name: string; sku: string }; supplierId: string; cost: number | null } | null;
  /** The supplier chosen on arrival, when the order is started from their page. */
  supplier?: string;
};
type Staged = { file: File; type: string; docType: string };

const moneyFmt = (n: number, cur: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: cur }).format(n);
const costFmt = fmtCost;
const fmtDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function NewOrderForm({ workspaceId, currency, today, suppliers, statuses, start = null, supplier = "" }: Props) {
  const firstSupplier = start?.supplierId || supplier;
  const router = useRouter();
  const [supplierId, setSupplierId] = useState(firstSupplier);
  const [pendingSupplier, setPendingSupplier] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [invoice, setInvoice] = useState("");
  const [status, setStatus] = useState("pending");
  // Production days start from the chosen supplier's default (decision 145) until the person types their own number.
  const defaultDaysOf = (id: string) => suppliers.find((x) => x.id === id)?.default_production_days ?? null;
  const [days, setDays] = useState(() => { const d = firstSupplier ? defaultDaysOf(firstSupplier) : null; return d ? String(d) : ""; });
  const [daysTyped, setDaysTyped] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>(() => start ? [{ productId: start.product.id, qty: "", cost: start.cost === null ? "" : costFmt(start.cost), defaultCost: start.cost, update: start.cost === null }] : []);
  const [q, setQ] = useState("");
  const [staged, setStaged] = useState<Staged[]>([]);
  const [docType, setDocType] = useState("invoice");
  const [docMsg, setDocMsg] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  // Problems on fields, by field (decision 107): supplier, date, days, lines, qty:<product id>, cost:<product id>.
  const [fe, setFe] = useState<Record<string, string>>({});
  const clr = (k: string) => setFe((f) => { if (!(k in f)) return f; const { [k]: _gone, ...rest } = f; return rest; });
  const ferr = (k: string) => <FieldError message={fe[k]} />;
  const inv = (k: string) => (fe[k] ? "invalid" : undefined);
  const [busy, setBusy] = useState(false);
  // Anything typed or chosen beyond how the screen opened counts as unsaved work (decision 118). A product line that came with "New order" from a product does not.
  const dirty = supplierId !== firstSupplier || date !== today || invoice !== "" || status !== "pending" || daysTyped || staged.length > 0
    || lines.length !== (start ? 1 : 0) || lines.some((l) => l.qty !== "" || l.cost !== (l.defaultCost === null ? "" : costFmt(l.defaultCost)));
  const [wait, setWait] = useState<{ label: string; done?: number; total?: number }>({ label: "Saving your order…" });
  const key = useRef(crypto.randomUUID());
  const fileInput = useRef<HTMLInputElement>(null);

  const taken = useMemo(() => new Set(lines.map((l) => l.productId)), [lines]);
  // Products are searched in the database after a short pause in typing (decision 111). `known` remembers every product seen, so a
  // line can show its name and SKU after the search results move on.
  const [results, setResults] = useState<OrderHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [known, setKnown] = useState<Record<string, { name: string; sku: string }>>(() => start ? { [start.product.id]: { name: start.product.name, sku: start.product.sku } } : {});
  const byId = useMemo(() => new Map(Object.entries(known)), [known]);
  const seq = useRef(0);
  useEffect(() => {
    const typed = q.trim();
    const mine = ++seq.current;
    if (!typed) { setResults([]); setSearching(false); setSearchError(null); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await searchOrderProducts(supplierId, typed);
        if (mine !== seq.current) return; // a newer search has started
        if (!res.ok) { setSearchError(res.error); setResults([]); }
        else {
          setSearchError(null); setResults(res.hits);
          setKnown((k) => ({ ...k, ...Object.fromEntries(res.hits.map((h) => [h.id, { name: h.name, sku: h.sku }])) }));
        }
      } catch {
        if (mine === seq.current) { setSearchError("The search could not run. Check your connection and try again."); setResults([]); }
      } finally {
        if (mine === seq.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, supplierId]);
  // Several products can be ticked, across searches, and added together (decision 163). Ticks are dropped when the supplier changes (prices differ).
  const [sel, setSel] = useState<Record<string, OrderHit>>({});
  useEffect(() => { setSel({}); }, [supplierId]);
  const selCount = Object.keys(sel).length;
  const hits = useMemo(() => results.map((h) => ({ product: h, linked: h.linked, cost: h.cost, taken: taken.has(h.id) })), [results, taken]);
  // Pictures are fetched only for the products on screen (search results and lines), then kept. "" means no picture.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const visibleIds = useMemo(() => [...new Set([...hits.map((h) => h.product.id), ...lines.map((l) => l.productId)])], [hits, lines]);
  useEffect(() => {
    const need = visibleIds.filter((id) => !asked.current.has(id));
    if (need.length === 0) return;
    need.forEach((id) => asked.current.add(id));
    let live = true;
    productThumbnails(need).then((got) => {
      if (live) setThumbs((t) => ({ ...t, ...Object.fromEntries(need.map((id) => [id, got[id] ?? ""])) }));
    }).catch(() => need.forEach((id) => asked.current.delete(id))); // try again next time they are shown
    return () => { live = false; };
  }, [visibleIds]);
  const pic = (id: string, name: string) => thumbs[id]
    ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={thumbs[id]} alt="" decoding="async" />
    : <Avatar name={name} />;

  const sub = subtotalCents(lines.flatMap((l) => {
    const qty = parseQty(l.qty), c = parseCost(l.cost);
    return qty !== null && c.value !== undefined ? [{ quantity: qty, unit_cost: c.value }] : [];
  }));
  const dn = days.trim();
  const dayOk = /^[1-9]\d{0,2}$/.test(dn) && Number(dn) <= 365;

  function toggle(h: OrderHit) {
    setSel((s) => { if (h.id in s) { const { [h.id]: _off, ...rest } = s; return rest; } return { ...s, [h.id]: h }; });
  }
  const shown = hits.filter((h) => !h.taken);
  const allShown = shown.length > 0 && shown.every((h) => h.product.id in sel);
  function toggleShown() {
    setSel((s) => {
      if (allShown) { const next = { ...s }; shown.forEach((h) => delete next[h.product.id]); return next; }
      return { ...s, ...Object.fromEntries(shown.map((h) => [h.product.id, h.product])) };
    });
  }
  function addSelected() {
    setLines((ls) => addPickedLines(ls, Object.values(sel), costFmt));
    setSel({});
    setQ("");
    clr("lines");
  }
  const patch = (i: number, p: Partial<DraftLine>) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...p } : l)));

  useEffect(() => {
    if (daysTyped) return;
    const d = defaultDaysOf(supplierId);
    setDays(d ? String(d) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId]);

  function changeSupplier(id: string) {
    if (id === supplierId) return;
    if (lines.length === 0) { setSupplierId(id); return; }
    // Nothing is chosen yet and no cost has been typed (an order started from a product): fill in this supplier's prices without asking.
    if (!supplierId && lines.every((l) => l.cost.trim() === "")) { void applySupplier(id); return; }
    setPendingSupplier(id);
  }
  const [changing, setChanging] = useState(false);
  async function confirmSupplier() { await applySupplier(pendingSupplier!); }
  async function applySupplier(id: string) {
    setChanging(true);
    try {
      // Costs are reset to the new supplier's catalogue prices; a product this supplier has no price for gets "Save this cost" ticked again (decision 167).
      const prices = await supplierPrices(id, lines.map((l) => l.productId));
      setLines((ls) => ls.map((l) => { const d = prices[l.productId] ?? null; return { ...l, defaultCost: d, cost: d === null ? "" : costFmt(d), update: d === null }; }));
      setSupplierId(id); setPendingSupplier(null);
    } catch {
      setErrors(["The supplier could not be changed. Check your connection and try again."]);
    } finally {
      setChanging(false);
    }
  }

  function stage(file: File | undefined) {
    if (!file) return;
    setDocMsg(null);
    const type = docMimeType(file.name, file.type);
    if (fileInput.current) fileInput.current.value = "";
    if (!type) return setDocMsg("That file type is not supported. Use a PDF, image, spreadsheet (xlsx or csv), Word file or text file.");
    if (file.size > MAX_FILE_BYTES) return setDocMsg("That file is larger than 25 MB.");
    setStaged((s) => [...s, { file, type, docType }]);
  }

  async function save() {
    // Every check runs and each problem shows on its own field, all at once (decision 107).
    const f: Record<string, string> = {};
    if (!supplierId) f.supplier = "Choose a supplier.";
    if (!date) f.date = "Order date is required.";
    if (!dayOk) f.days = "Enter whole business days from 1 to 365.";
    if (lines.length === 0) f.lines = "Add at least one product line.";
    lines.forEach((l) => {
      if (parseQty(l.qty) === null) f[`qty:${l.productId}`] = "Quantity must be a whole number of 1 or more.";
      const c = parseCost(l.cost);
      if (c.error) f[`cost:${l.productId}`] = `${c.error}.`;
    });
    setFe(f);
    setErrors([]);
    if (Object.keys(f).length) {
      setTimeout(() => { const el = document.querySelector<HTMLElement>(".invalid, .ferr"); el?.scrollIntoView({ block: "center", behavior: "smooth" }); (el as HTMLInputElement | null)?.focus?.({ preventScroll: true }); }, 0);
      return;
    }
    setBusy(true);
    setWait({ label: "Saving your order…" });
    try {
      const res = await createOrderDraft({
        supplier_id: supplierId, order_date: date, production_days: dn, status, invoice, idempotency_key: key.current,
        lines: lines.map((l) => ({ product_id: l.productId, quantity: l.qty, unit_cost: l.cost, update_catalogue: l.update && costPrompt(l) !== "none" })),
      });
      if (!res.ok) { setErrors([res.error]); return; }
      // The order is saved. Attach the staged files; a failed upload never undoes the order.
      const failed: string[] = [];
      if (staged.length) {
        const supabase = createBrowserSupabase();
        let n = 0;
        for (const s of staged) {
          setWait({ label: "Attaching your files", done: n++, total: staged.length });
          const id = crypto.randomUUID();
          const path = storagePath(workspaceId, id, s.file.name);
          const up = await supabase.storage.from("workspace-files").upload(path, s.file, { contentType: s.type, upsert: false });
          const problem = up.error ? "upload failed" : await addOrderDocument(res.orderId, s.docType, { id, path, name: s.file.name, type: s.type, size: s.file.size });
          if (problem) failed.push(s.file.name);
        }
      }
      const notes = [...res.warnings, ...(failed.length ? [`These files did not attach, so add them on the order page: ${failed.join(", ")}.`] : [])];
      navigateAfterSave(router, `/orders/${res.orderId}${notes.length ? `?error=${encodeURIComponent(notes.join(" "))}` : ""}`);
    } catch {
      setErrors(["The order could not be saved. Check your connection and try again. Retrying will not create a duplicate."]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <UnsavedGuard dirty={dirty} />
    <div className="cols">
      <div className="stack">
        <section className="card">
          <header><h3>Order details</h3></header>
          <div className="grid2">
            <label className="field"><span>Supplier</span>
              <select className={inv("supplier")} value={supplierId} onChange={(e) => { clr("supplier"); changeSupplier(e.target.value); }}>
                <option value="" disabled>Choose a supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>{ferr("supplier")}</label>
            <label className="field"><span>Order date</span><DatePicker className={inv("date")} value={date} today={today} onChange={(v) => { clr("date"); setDate(v); }} />{ferr("date")}</label>
            <label className="field"><span>Supplier invoice number (optional)</span><input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
            <label className="field"><span>Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select></label>
            <label className="field"><span>Production days (business days)</span>
              <input inputMode="numeric" className={inv("days")} value={days} onChange={(e) => { clr("days"); setDaysTyped(true); setDays(e.target.value); }} placeholder="e.g. 20" />{ferr("days")}</label>
          </div>
          <div className="small muted" style={{ marginTop: 8 }}>
            {status === "pending"
              ? "Pending: production days start counting, and any balance is projected, once the order leaves Pending (supplier confirmed)."
              : dayOk && date
                ? `Estimated ready ${fmtDate(addBizDays(date, Number(dn)))}, ${dn} business day${dn === "1" ? "" : "s"} after the order date. Any unpaid product balance is projected due that day.`
                : "Required. Counted in business days from the order date; sets the estimated ready date and when any balance comes due."}
          </div>
          <ConfirmDialog open={!!pendingSupplier} heading="Change supplier?" confirmLabel="Change supplier" cancelLabel="Keep current supplier" busy={changing}
            onConfirm={confirmSupplier} onCancel={() => setPendingSupplier(null)}>
            <p className="muted" style={{ marginTop: 0 }}>Changing supplier clears line costs and any pending price updates.</p>
          </ConfirmDialog>
        </section>

        <section className="card">
          <header><h3>Products</h3></header>
          <label className="field"><span>Search the catalogue by name, SKU or GTIN</span>
            <SearchField value={q} onChange={setQ} disabled={!supplierId} placeholder={supplierId ? "Start typing…" : "Choose a supplier first"} /></label>
          <div className="picklist">
            {searching && <FunLoader kind="search" label="Searching the catalogue" compact />}
            {searchError && <div className="small" role="alert" style={{ padding: 10, color: "var(--bad)" }}>{searchError}</div>}
            {q.trim() && !searching && !searchError && hits.length === 0 && <div className="muted small" style={{ padding: 10 }}>No products match.</div>}
            {hits.map((h) => (
              <button type="button" className="pick" key={h.product.id} disabled={h.taken} aria-pressed={h.product.id in sel} onClick={() => toggle(h.product)}>
                <span className="row" style={{ minWidth: 0, gap: 10, flexWrap: "nowrap" }}><span className="pickbox" aria-hidden="true">{h.product.id in sel ? "✓" : ""}</span>{pic(h.product.id, h.product.name)}<span style={{ minWidth: 0 }}><b>{h.product.name}</b> <span className="mono muted">{h.product.sku}</span></span></span>
                <span className={`small ${h.linked ? "pass" : "muted"}`} style={{ whiteSpace: "nowrap" }}>
                  {h.taken ? "Already added" : h.linked ? `Linked · ${moneyFmt(h.cost ?? 0, currency)}` : "Not linked"}
                </span>
              </button>
            ))}
          </div>
          {(selCount > 0 || shown.length > 1) && (
            <div className="pickbar">
              {shown.length > 1 && <button type="button" className="pickbtn" onClick={toggleShown}>{allShown ? "Clear these" : `Select all ${shown.length} shown`}</button>}
              <span className="grow" />
              {selCount > 0 && <button type="button" className="pickbtn" onClick={() => setSel({})}>Clear</button>}
              <button type="button" className="primary" disabled={selCount === 0} onClick={addSelected}>{selCount === 0 ? "Add selected" : `Add ${selCount} product${selCount === 1 ? "" : "s"}`}</button>
            </div>
          )}
          <div style={{ marginTop: 14 }}>
            {lines.length === 0 && <div className="muted">No products added yet. Search above and tick one or more to add.</div>}
            <FieldError message={fe.lines} />
            {lines.map((l, i) => {
              const p = byId.get(l.productId);
              const qty = parseQty(l.qty), c = parseCost(l.cost);
              const prompt = costPrompt(l);
              return (
                <div className="card" key={l.productId} style={{ marginBottom: 10, padding: 10 }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <div className="row" style={{ minWidth: 0, gap: 10, flexWrap: "nowrap" }}>{pic(l.productId, p?.name ?? "")}<div style={{ minWidth: 0 }}><b>{p?.name}</b><div className="mono muted">{p?.sku}</div></div></div>
                    <button type="button" onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))} aria-label={`Remove ${p?.name}`}>Remove</button>
                  </div>
                  <div className="grid3" style={{ marginTop: 8 }}>
                    <label className="field"><span>Quantity</span><input inputMode="numeric" autoFocus={!!start && l.productId === start.product.id} className={inv(`qty:${l.productId}`)} value={l.qty} onChange={(e) => { clr(`qty:${l.productId}`); patch(i, { qty: e.target.value }); }} />{ferr(`qty:${l.productId}`)}</label>
                    <label className="field"><span>Unit cost</span>
                      <CostInput className={inv(`cost:${l.productId}`)} value={l.cost} onChange={(e) => { clr(`cost:${l.productId}`); patch(i, { cost: e.target.value }); }} />{ferr(`cost:${l.productId}`)}
                      <small className="fieldhint">{l.defaultCost !== null ? `Default ${costFmt(l.defaultCost)}` : "Not linked: enter manually"}</small></label>
                    <div className="field"><span>Line total</span>
                      <div className="num" style={{ textAlign: "left", padding: "7px 0" }}>{qty !== null && c.value !== undefined ? moneyFmt(subtotalCents([{ quantity: qty, unit_cost: c.value }]) / 100, currency) : "—"}</div></div>
                  </div>
                  {prompt !== "none" && (
                    <label className="note" style={{ display: "block" }}>
                      <span>{prompt === "change" ? "Update this supplier's catalogue cost for this product?" : "Save this cost for future orders?"}</span><br />
                      <input type="checkbox" checked={l.update} onChange={(e) => patch(i, { update: e.target.checked })} />{" "}
                      <span>{prompt === "change"
                        ? `Yes, change the default from ${costFmt(l.defaultCost ?? 0)} to ${costFmt(c.value ?? 0)}. Otherwise this applies to this order only.`
                        : `Yes, link this product to the supplier at ${costFmt(c.value ?? 0)}. Otherwise this applies to this order only.`}</span>
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <div className="stack">
        <section className="card">
          <header><h3>Summary</h3></header>
          <dl className="sum"><dt>Products</dt><dd>{lines.length}</dd><dt>Product subtotal</dt><dd className="big">{moneyFmt(sub / 100, currency)}</dd></dl>
          {busy && <FunLoader kind={wait.total ? "upload" : "work"} label={wait.label} done={wait.done} total={wait.total} compact />}
          {errors.length > 0 && <div className="errs" role="alert"><ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
          <div className="row" style={{ marginTop: 12 }}><button type="button" className="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save order"}</button></div>
          <p className="muted small">Needs at least one line. Freight and payments are entered after saving.</p>
        </section>

        <section className="card">
          <header><h3>Documents</h3></header>
          {staged.length > 0 && (
            <ul style={{ listStyle: "none", padding: 0, margin: "0 0 10px" }}>
              {staged.map((s, i) => (
                <li key={i} className="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{s.file.name} <span className="muted small">({DOCUMENT_TYPES.find((d) => d.value === s.docType)?.label})</span></span>
                  <button type="button" onClick={() => setStaged((x) => x.filter((_, n) => n !== i))}>Remove</button>
                </li>
              ))}
            </ul>
          )}
          <label className="field"><span>Kind of document</span>
            <select value={docType} onChange={(e) => setDocType(e.target.value)}>{DOCUMENT_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
          <input ref={fileInput} type="file" accept={DOC_ACCEPT} hidden onChange={(e) => stage(e.target.files?.[0])} />
          <button type="button" onClick={() => fileInput.current?.click()}>Add a file</button>
          <p className="muted small" style={{ margin: "8px 0 0" }}>PDF, image, spreadsheet, Word or text file, up to 25 MB. Attached when the order is saved.</p>
          {docMsg && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{docMsg}</p>}
        </section>
      </div>
    </div>
    </>
  );
}
