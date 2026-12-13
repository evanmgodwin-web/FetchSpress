"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveOrderLines } from "@/app/(app)/orders/line-actions";
import { Avatar } from "@/components/Avatar";
import { FieldError } from "@/components/FieldError";
import { useToast } from "@/components/Toast";
import { checkLineRows, isEdited, validCost, validQty, type NewLine } from "@/lib/orderLineEdit";

export type EditorLine = { id: string; name: string; sku: string; qty: string; cost: string; image: string | null };
export type Addable = { id: string; name: string; sku: string; price: number };
type Props = { orderId: string; currency: string; supplierName: string; lines: EditorLine[]; addable: Addable[] };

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
export function OrderLinesEditor({ orderId, currency, supplierName, lines, addable }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [vals, setVals] = useState<Record<string, { qty: string; cost: string }>>(() => Object.fromEntries(lines.map((l) => [l.id, { qty: l.qty, cost: l.cost }])));
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [news, setNews] = useState<NewLine[]>([]);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();

  const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  const total = (qty: string, cost: string) => (validQty(qty) && validCost(cost) ? money(Math.round(Number(qty) * Number(cost) * 100) / 100) : "—");
  const clr = (k: string) => setFe((f) => { if (!(k in f)) return f; const { [k]: _gone, ...rest } = f; return rest; });
  const inv = (k: string, extra = "") => [fe[k] ? "invalid" : "", extra].filter(Boolean).join(" ") || undefined;

  const qtyEdited = (l: EditorLine) => isEdited(l.qty, vals[l.id].qty);
  const costEdited = (l: EditorLine) => isEdited(l.cost, vals[l.id].cost);
  const dirty = news.length > 0 || gone.size > 0 || lines.some((l) => !gone.has(l.id) && (qtyEdited(l) || costEdited(l)));
  const taken = new Set(news.map((n) => n.productId).filter(Boolean));
  const priceOf = new Map(addable.map((a) => [a.id, a.price]));
  const canAdd = addable.length > news.length;

  const patchLine = (id: string, p: Partial<{ qty: string; cost: string }>) => setVals((v) => ({ ...v, [id]: { ...v[id], ...p } }));
  const patchNew = (key: string, p: Partial<NewLine>) => setNews((ns) => ns.map((n) => (n.key === key ? { ...n, ...p } : n)));
  const addRow = () => setNews((ns) => [...ns, { key: crypto.randomUUID(), productId: "", qty: "", cost: "" }]);
  const dropRow = (key: string) => { setNews((ns) => ns.filter((n) => n.key !== key)); setFe((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.endsWith(`:${key}`)))); };
  const removeLine = (id: string) => { setGone((g) => new Set(g).add(id)); setFe((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.endsWith(`:${id}`)))); };
  const undoRemove = (id: string) => setGone((g) => { const n = new Set(g); n.delete(id); return n; });

  async function save() {
    const kept = lines.filter((l) => !gone.has(l.id));
    const edits = kept.filter((l) => qtyEdited(l) || costEdited(l)).map((l) => ({ id: l.id, qty: vals[l.id].qty, cost: vals[l.id].cost }));
    // Untouched lines are not checked: only what was changed, plus the new rows.
    const problems = checkLineRows(edits, news);
    if (Object.keys(problems).length) { setFe(problems); return; }
    if (kept.length + news.length < 1) { toast("An order must keep at least one line.", { kind: "error" }); return; }
    setFe({}); setBusy(true);
    try {
      const res = await saveOrderLines({ orderId, edits, removes: [...gone], adds: news });
      if (res.ok) { toast("Order lines saved"); startTransition(() => router.refresh()); return; }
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
      <div className="tw">
        <table>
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
                  <td className="num"><input inputMode="decimal" disabled={off} value={vals[l.id].cost} aria-label={`Unit cost of ${l.name}`} className={inv(`cost:${l.id}`, `narrowin${costEdited(l) ? " edited" : ""}`)} style={{ textAlign: "right" }} onChange={(e) => { clr(`cost:${l.id}`); patchLine(l.id, { cost: e.target.value }); }} /><FieldError message={fe[`cost:${l.id}`]} /></td>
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
                  <select aria-label="Product to add" value={n.productId} className={inv(`product:${n.key}`)} onChange={(e) => { clr(`product:${n.key}`); clr(`cost:${n.key}`); patchNew(n.key, { productId: e.target.value }); }}>
                    <option value="">Choose a product</option>
                    {addable.filter((a) => a.id === n.productId || !taken.has(a.id)).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.sku}) · {money(a.price)}</option>)}
                  </select>
                  <FieldError message={fe[`product:${n.key}`]} />
                </td>
                <td className="num"><input inputMode="numeric" aria-label="Quantity" placeholder="Qty" value={n.qty} className={inv(`qty:${n.key}`, "narrowin edited")} style={{ textAlign: "right" }} onChange={(e) => { clr(`qty:${n.key}`); patchNew(n.key, { qty: e.target.value }); }} /><FieldError message={fe[`qty:${n.key}`]} /></td>
                <td className="num"><input inputMode="decimal" aria-label="Unit cost (blank is the supplier price)" placeholder={priceOf.has(n.productId) ? String(priceOf.get(n.productId)) : "Supplier price"} value={n.cost} className={inv(`cost:${n.key}`, "narrowin edited")} style={{ textAlign: "right" }} onChange={(e) => { clr(`cost:${n.key}`); patchNew(n.key, { cost: e.target.value }); }} /><FieldError message={fe[`cost:${n.key}`]} /></td>
                <td className="num">{total(n.qty, n.cost.trim() === "" ? String(priceOf.get(n.productId) ?? "") : n.cost)}</td>
                <td className="num"><button type="button" className="icobtn" data-tip="Remove row" aria-label="Remove this new row" onClick={() => dropRow(n.key)}>{TRASH}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="linesbar">
        {canAdd
          ? <button type="button" onClick={addRow}>+ Add product</button>
          : <p className="muted small">{addable.length === 0 ? `Every product priced by ${supplierName} is already on this order. Add a price for another product in the Catalogue to list it here.` : "Every product this supplier prices is already in a row."}</p>}
        <button type="button" className="primary" disabled={!dirty || busy || pending} onClick={save}>{busy || pending ? "Saving…" : "Save"}</button>
      </div>
    </>
  );
}
