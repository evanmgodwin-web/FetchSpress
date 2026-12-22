"use client";

import { fmtCost } from "@/lib/costInput";
import { CostInput } from "@/components/CostInput";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveOrderLines } from "@/app/(app)/orders/line-actions";
import { searchOrderProducts } from "@/app/(app)/orders/product-search-actions";
import { Avatar } from "@/components/Avatar";
import { FieldError } from "@/components/FieldError";
import { FunLoader } from "@/components/FunLoader";
import { UnsavedGuard } from "@/components/UnsavedGuard";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { matchesSearch, searchText } from "@/lib/liveSearch";
import { costPrompt, parseCost, type OrderHit } from "@/lib/orderDraft";
import { useToast } from "@/components/Toast";
import { checkLineRows, isEdited, validCost, validQty, type NewLine } from "@/lib/orderLineEdit";
import { DataTable } from "@/components/DataTable";

export type EditorLine = { id: string; productId: string; name: string; sku: string; qty: string; cost: string; image: string | null };
type Props = { orderId: string; supplierId: string; supplierName: string; currency: string; lines: EditorLine[]; linked: OrderHit[]; /** The supplier's current catalogue cost for each product already on the order. */ catalogue: Record<string, number> };

const TRASH = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
  </svg>
);

/**
 * The editable Products table on an order (decision 116). Quantities and costs are edited in place, "Add a product" adds a new row,
 * the trash can removes a line (or drops a new row), and one Save at the bottom applies everything at once. Edited fields are
 * coloured until they are changed back; Save stays off until something differs.
 */
export function OrderLinesEditor({ orderId, supplierId, supplierName, currency, lines, linked, catalogue }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [vals, setVals] = useState<Record<string, { qty: string; cost: string }>>(() => Object.fromEntries(lines.map((l) => [l.id, { qty: l.qty, cost: l.cost }])));
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [news, setNews] = useState<NewLine[]>([]);
  const [picked, setPicked] = useState<Record<string, OrderHit>>({}); // the product chosen in each new row, by row key
  const [fe, setFe] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  // Changed costs waiting for the answer to "update the supplier's catalogue cost too?" (decision 174)
  const [asking, setAsking] = useState<{ id: string; name: string; from: number | null; to: number }[] | null>(null);

  const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  const total = (qty: string, cost: string) => (validQty(qty) && validCost(cost) ? money(Math.round(Number(qty) * Number(cost) * 100) / 100) : "—");
  const clr = (k: string) => setFe((f) => { if (!(k in f)) return f; const { [k]: _gone, ...rest } = f; return rest; });
  const inv = (k: string, extra = "") => [fe[k] ? "invalid" : "", extra].filter(Boolean).join(" ") || undefined;

  const qtyEdited = (l: EditorLine) => isEdited(l.qty, vals[l.id].qty);
  const costEdited = (l: EditorLine) => isEdited(l.cost, vals[l.id].cost);
  const dirty = news.length > 0 || gone.size > 0 || lines.some((l) => !gone.has(l.id) && (qtyEdited(l) || costEdited(l)));
  // Products already on the order or chosen in another new row cannot be picked again.
  const taken = new Set([...lines.map((l) => l.productId), ...news.map((n) => n.productId).filter(Boolean)]);

  // A new row's cost counts as changed when it differs from the supplier's price (or, for a product the supplier does not price, once something is typed).
  const newCostEdited = (n: NewLine) => { const h = picked[n.key]; return !!h && (h.linked ? isEdited(String(h.cost), n.cost) : n.cost.trim() !== ""); };
  const patchLine = (id: string, p: Partial<{ qty: string; cost: string }>) => setVals((v) => ({ ...v, [id]: { ...v[id], ...p } }));
  const patchNew = (key: string, p: Partial<NewLine>) => setNews((ns) => ns.map((n) => (n.key === key ? { ...n, ...p } : n)));
  const addRow = () => setNews((ns) => [...ns, { key: crypto.randomUUID(), productId: "", qty: "", cost: "" }]);
  const choose = (key: string, hit: OrderHit | null) => { setPicked((p) => { const { [key]: _x, ...rest } = p; return hit ? { ...rest, [key]: hit } : rest; }); patchNew(key, { productId: hit?.id ?? "", cost: hit?.linked ? fmtCost(Number(hit.cost)) : "", update: !!hit && !hit.linked }); clr(`product:${key}`); clr(`cost:${key}`); };
  // Several products picked from one row's list (decision 164): the first fills this row, the rest become new rows right after it, each with the supplier's price.
  const chooseMany = (key: string, hits: OrderHit[]) => {
    if (hits.length === 0) return;
    const [first, ...rest] = hits;
    choose(key, first);
    if (rest.length === 0) return;
    const extra: NewLine[] = rest.map((h) => ({ key: crypto.randomUUID(), productId: h.id, qty: "", cost: h.linked ? fmtCost(Number(h.cost)) : "", update: !h.linked }));
    setNews((ns) => { const i = ns.findIndex((n) => n.key === key); const out = [...ns]; out.splice(i + 1, 0, ...extra); return out; });
    setPicked((p) => ({ ...p, ...Object.fromEntries(extra.map((n, i) => [n.key, rest[i]])) }));
  };
  const dropRow = (key: string) => { setNews((ns) => ns.filter((n) => n.key !== key)); setFe((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.endsWith(`:${key}`)))); };
  const removeLine = (id: string) => { setGone((g) => new Set(g).add(id)); setFe((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.endsWith(`:${id}`)))); };
  const undoRemove = (id: string) => setGone((g) => { const n = new Set(g); n.delete(id); return n; });

  async function save(choice?: "update" | "orderonly") {
    const kept = lines.filter((l) => !gone.has(l.id));
        // Lines whose cost was changed to something other than the supplier's catalogue price (or the supplier has no price yet)
    const asks = kept.filter((l) => costEdited(l) && validCost(vals[l.id].cost)).flatMap((l) => {
      const from = catalogue[l.productId] ?? null;
      const to = Number(vals[l.id].cost);
      return from !== null && from === to ? [] : [{ id: l.id, name: l.name, from, to }];
    });
    const askIds = new Set(choice === "update" ? asks.map((a) => a.id) : []);
    const edits = kept.filter((l) => qtyEdited(l) || costEdited(l)).map((l) => ({ id: l.id, qty: vals[l.id].qty, cost: vals[l.id].cost, update: askIds.has(l.id) }));
    // Untouched lines are not checked: only what was changed, plus the new rows.
    const problems = checkLineRows(edits, news);
    if (Object.keys(problems).length) { setFe(problems); return; }
    if (kept.length + news.length < 1) { toast("An order must keep at least one line.", { kind: "error" }); return; }
    if (choice === undefined && asks.length > 0) { setFe({}); setAsking(asks); return; }
    setFe({}); setBusy(true);
    try {
      const res = await saveOrderLines({ orderId, edits, removes: [...gone], adds: news.map((n) => ({ ...n, update: n.update && costPrompt({ productId: n.productId, qty: n.qty, cost: n.cost, defaultCost: picked[n.key]?.linked ? picked[n.key].cost : null, update: true }) !== "none" })) });
      if (res.ok) { toast("Order lines saved"); for (const w of res.warnings ?? []) toast(w, { kind: "error" }); startTransition(() => router.refresh()); return; }
      if (res.fields) setFe(res.fields);
      if (res.error) { toast(res.error, { kind: "error" }); startTransition(() => router.refresh()); }
    } catch {
      toast("The lines could not be saved. Check your connection and try again.", { kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <UnsavedGuard dirty={dirty} />
      <ConfirmDialog
        open={asking !== null} heading={`Update ${supplierName}'s catalogue cost?`} confirmLabel="Update catalogue" secondaryLabel="This order only"
        onConfirm={() => { setAsking(null); void save("update"); }} onSecondary={() => { setAsking(null); void save("orderonly"); }} onCancel={() => setAsking(null)}
      >
        <p className="muted" style={{ marginTop: 0 }}>You changed the unit cost on this order. Keep the new cost as the price for future orders too?</p>
        <ul className="plain">
          {(asking ?? []).map((a) => <li key={a.id}><b>{a.name}</b><span className="muted small"> {a.from === null ? `not priced by ${supplierName} yet, would be linked at ${a.to}` : `${a.from} to ${a.to}`}</span></li>)}
        </ul>
      </ConfirmDialog>
      <DataTable>
          <thead><tr><th aria-label="Picture"></th><th>Product (snapshot)</th><th>SKU</th><th className="num">Qty</th><th className="num">Unit cost</th><th className="num">Line total</th><th aria-label="Remove"></th></tr></thead>
          <tbody>
            {lines.map((l) => {
              const off = gone.has(l.id);
              return (
                <tr key={l.id} className={off ? "rowgone" : undefined}>
                  <td className="thumbcell">{l.image ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={l.image} alt="" loading="lazy" decoding="async" /> : <Avatar name={l.name} />}</td>
                  <td>{l.name}</td>
                  <td className="mono">{l.sku}</td>
                  <td className="num"><input inputMode="numeric" disabled={off} value={vals[l.id].qty} aria-label={`Quantity of ${l.name}`} className={inv(`qty:${l.id}`, `narrowin${qtyEdited(l) ? " edited" : ""}`)} style={{ textAlign: "right" }} onChange={(e) => { clr(`qty:${l.id}`); patchLine(l.id, { qty: e.target.value }); }} /><FieldError message={fe[`qty:${l.id}`]} /></td>
                  <td className="num"><CostInput disabled={off} value={vals[l.id].cost} aria-label={`Unit cost of ${l.name}`} className={inv(`cost:${l.id}`, `narrowin${costEdited(l) ? " edited" : ""}`)} style={{ textAlign: "right" }} onChange={(e) => { clr(`cost:${l.id}`); patchLine(l.id, { cost: e.target.value }); }} /><FieldError message={fe[`cost:${l.id}`]} /></td>
                  <td className="num">{off ? "—" : total(vals[l.id].qty, vals[l.id].cost)}</td>
                  <td className="num">
                    {off
                      ? <button type="button" className="linkbtn" onClick={() => undoRemove(l.id)}>Undo</button>
                      : <button type="button" className="icobtn" data-tip="Remove" aria-label={`Remove ${l.name} from this order`} onClick={() => removeLine(l.id)}>{TRASH}</button>}
                  </td>
                </tr>
              );
            })}
            {news.map((n) => (
              <tr key={n.key} className="rownew">
                <td colSpan={3}>
                  <NewRowProduct supplierId={supplierId} supplierName={supplierName} currency={currency} linked={linked} hit={picked[n.key] ?? null} cost={n.cost} taken={taken} invalid={!!fe[`product:${n.key}`]} onChooseMany={(hs) => chooseMany(n.key, hs)} />
                  <FieldError message={fe[`product:${n.key}`]} />
                  {(() => {
                    const h = picked[n.key];
                    if (!h) return null;
                    const prompt = costPrompt({ productId: h.id, qty: n.qty, cost: n.cost, defaultCost: h.linked ? h.cost : null, update: !!n.update });
                    if (prompt === "none") return null;
                    const typed = parseCost(n.cost).value ?? 0;
                    return (
                      <label className="note" style={{ display: "block", marginTop: 6 }}>
                        <input type="checkbox" checked={!!n.update} onChange={(e) => patchNew(n.key, { update: e.target.checked })} />{" "}
                        <span>{prompt === "change" ? `Also change ${supplierName}'s catalogue cost from ${h.cost} to ${typed}` : `Also link this product to ${supplierName} at ${typed}`}. Otherwise this applies to this order only.</span>
                      </label>
                    );
                  })()}
                </td>
                <td className="num"><input inputMode="numeric" aria-label="Quantity" placeholder="Qty" value={n.qty} className={inv(`qty:${n.key}`, `narrowin${n.qty.trim() !== "" ? " edited" : ""}`)} style={{ textAlign: "right" }} onChange={(e) => { clr(`qty:${n.key}`); patchNew(n.key, { qty: e.target.value }); }} /><FieldError message={fe[`qty:${n.key}`]} /></td>
                <td className="num"><CostInput aria-label="Unit cost (blank is the supplier price)" placeholder={!picked[n.key] ? "Unit cost" : "Enter cost"} value={n.cost} className={inv(`cost:${n.key}`, `narrowin${newCostEdited(n) ? " edited" : ""}`)} style={{ textAlign: "right" }} onChange={(e) => { clr(`cost:${n.key}`); patchNew(n.key, { cost: e.target.value }); }} onBlur={() => { const h = picked[n.key]; if (h?.linked && n.cost.trim() === "") patchNew(n.key, { cost: String(h.cost) }); }} /><FieldError message={fe[`cost:${n.key}`]} /></td>
                <td className="num">{total(n.qty, n.cost.trim() === "" ? String(picked[n.key]?.cost ?? "") : n.cost)}</td>
                <td className="num"><button type="button" className="icobtn" data-tip="Remove row" aria-label="Remove this new row" onClick={() => dropRow(n.key)}>{TRASH}</button></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      <div className="linesbar">
        <button type="button" onClick={addRow}>+ Add product</button>
        <button type="button" className="primary" disabled={!dirty || busy || pending} onClick={() => void save()}>{busy || pending ? "Saving…" : "Save"}</button>
      </div>
    </>
  );
}

/** The product part of a new row: search the whole catalogue by name, SKU or GTIN (decision 117), then show the chosen product. */
function NewRowProduct({ supplierId, supplierName, currency, linked, hit, cost, taken, invalid, onChooseMany }: { supplierId: string; supplierName: string; currency: string; linked: OrderHit[]; hit: OrderHit | null; cost: string; taken: Set<string>; invalid: boolean; onChooseMany: (hs: OrderHit[]) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<OrderHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<{ top: number; left: number; width: number; max: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false); // the whole-catalogue search runs only after the person asks for it
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<string, OrderHit>>({}); // ticked products; kept while the search changes
  const seq = useRef(0);
  useEffect(() => {
    const typed = q.trim();
    const mine = ++seq.current;
    if (!wide || !typed) { setResults([]); setSearching(false); setErr(null); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await searchOrderProducts(supplierId, typed);
        if (mine !== seq.current) return;
        if (res.ok) { setResults(res.hits); setErr(null); } else { setResults([]); setErr(res.error); }
      } catch {
        if (mine === seq.current) { setResults([]); setErr("The search could not run. Check your connection and try again."); }
      } finally {
        if (mine === seq.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, supplierId, wide]);
  const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);

  // The list floats over the page instead of pushing it down. It is placed with fixed coordinates so the table's own scrolling cannot clip it.
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(Math.max(r.width, 440), window.innerWidth - 16);
      setBox({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), width, max: Math.max(160, Math.min(320, window.innerHeight - r.bottom - 16)) });
    };
    place();
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (hit) {
    // Once chosen, only the product is shown; the supplier's price is mentioned only when the typed cost differs from it.
    const differs = hit.linked && cost.trim() !== "" && isEdited(String(hit.cost), cost);
    return (
      <div className="chosen">
        <span style={{ minWidth: 0 }}><b>{hit.name}</b> <span className="mono muted">{hit.sku}</span></span>
        {!hit.linked && <span className="small muted">Not priced by this supplier: enter a unit cost</span>}
        {differs && <span className="small muted">Current supplier price {money(hit.cost ?? 0)}</span>}
      </div>
    );
  }

  // Only the supplier's own products are listed, filtered as you type. The rest of the catalogue is searched only when asked for,
  // and its results go under a divider (decision 117).
  const typed = q.trim();
  const mine = typed ? linked.filter((h) => matchesSearch(searchText(h.name, h.sku, h.gtin), typed)) : linked;
  const mineIds = new Set(mine.map((h) => h.id));
  const others = results.filter((h) => !mineIds.has(h.id)); // includes the supplier's products the quick filter missed, and ones already on the order (greyed)
  const toggle = (h: OrderHit) => setSel((s) => { if (h.id in s) { const { [h.id]: _off, ...rest } = s; return rest; } return { ...s, [h.id]: h }; });
  const shown = [...mine, ...(wide ? others : [])].filter((h) => !taken.has(h.id));
  const allShown = shown.length > 0 && shown.every((h) => h.id in sel);
  const selCount = Object.keys(sel).length;
  const toggleShown = () => setSel((s) => {
    if (allShown) { const next = { ...s }; shown.forEach((h) => delete next[h.id]); return next; }
    return { ...s, ...Object.fromEntries(shown.map((h) => [h.id, h])) };
  });
  const addSelected = () => { const picks = Object.values(sel); setSel({}); setQ(""); setWide(false); setOpen(false); onChooseMany(picks); };
  const row = (h: OrderHit) => (
    <button type="button" className="pick" key={h.id} disabled={taken.has(h.id)} aria-pressed={h.id in sel} onClick={() => toggle(h)}>
      <span className="row" style={{ minWidth: 0, gap: 10, flexWrap: "nowrap" }}><span className="pickbox" aria-hidden="true">{h.id in sel ? "✓" : ""}</span><span style={{ minWidth: 0 }}><b>{h.name}</b> <span className="mono muted">{h.sku}</span></span></span>
      <span className={`small ${h.linked ? "pass" : "muted"}`} style={{ whiteSpace: "nowrap" }}>{taken.has(h.id) ? "Already on this order" : h.linked ? `Linked · ${money(h.cost ?? 0)}` : "Not linked"}</span>
    </button>
  );
  return (
    <div ref={wrap} className="combo">
      <input aria-label="Search to add a product" aria-expanded={open} placeholder={`Choose or search ${supplierName}'s products…`} value={q} className={invalid ? "invalid" : undefined} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      {open && box && (
        <div className="picklist floating" style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.max }}>
          {mine.map(row)}
          {mine.length === 0 && <div className="muted small" style={{ padding: 10 }}>{linked.length === 0 ? `${supplierName} has no other priced products to add.` : `No ${supplierName} products match.`}</div>}
          {typed && !wide && <button type="button" className="pick morelink" onClick={() => setWide(true)}>Not listed? Search the whole catalogue for “{typed}”</button>}
          {wide && typed && <div className="pickdiv" role="separator"><span>Other items in the catalogue</span></div>}
          {wide && typed && searching && <FunLoader kind="search" label="Searching the catalogue" compact />}
          {wide && err && <div className="small" role="alert" style={{ padding: 10, color: "var(--bad)" }}>{err}</div>}
          {wide && typed && !searching && !err && others.length === 0 && <div className="muted small" style={{ padding: 10 }}>Nothing else in the catalogue matches.</div>}
          {wide && others.map(row)}
          {!typed && <div className="muted small" style={{ padding: "8px 10px" }}>Not in the list? Type a name, SKU or GTIN, then search the whole catalogue.</div>}
          {(selCount > 0 || shown.length > 1) && (
            <div className="pickbar sticky">
              {shown.length > 1 && <button type="button" className="pickbtn" onClick={toggleShown}>{allShown ? "Clear these" : `Select all ${shown.length} shown`}</button>}
              <span className="grow" />
              {selCount > 0 && <button type="button" className="pickbtn" onClick={() => setSel({})}>Clear</button>}
              <button type="button" className="primary" disabled={selCount === 0} onClick={addSelected}>{selCount === 0 ? "Add selected" : `Add ${selCount} product${selCount === 1 ? "" : "s"}`}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
