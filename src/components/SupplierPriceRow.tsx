"use client";

import { CostInput } from "@/components/CostInput";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Avatar } from "@/components/Avatar";
import { marginPct } from "@/lib/margin";
import { Button } from "@/components/Button";
import { QvRow, type RowCol } from "@/components/QvList";
import { Chip } from "@/components/Chip";
import { useMargin } from "@/components/MarginPricing";

type Props = {
  productId: string;
  priceId: string;
  supplierId: string;
  photoUrl: string | null; // the supplier's contact photo, if they have one
  name: string;
  cost: string;           // current cost, already formatted (at least 2 decimals)
  updated: string;        // when the price last changed, already formatted
};

const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M13.5 6.5l4 4" /></svg>
);
const DotsIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
);

export const PRICE_COLS: RowCol[] = [{ head: "Margin", w: 90 }];

/**
 * One supplier price on the product page (decisions 171 and 271): a list row with the supplier, the margin at this price and the unit cost.
 * The pencil edits the cost in place (Enter saves, Esc cancels). The supplier used for margin carries that label; the others have a
 * "Use for margin" button, which saves by itself and recalculates the margin. Archive lives in the "..." menu.
 */
export function SupplierPriceRow({ productId, priceId, supplierId, photoUrl, name, cost, updated }: Props) {
  const { basis, hint, choose, revert, msrp, currency } = useMargin();
  const used = basis.flagId === priceId;
  const locked = basis.locked && used;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState(false);
  const costInput = useRef<HTMLInputElement>(null);
  const marginForm = useRef<HTMLFormElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);

  useEffect(() => { if (editing) costInput.current?.focus(); }, [editing]);
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => { if (!menuBox.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const n = Number(cost);
  const shown = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
  const pct = marginPct(msrp, n);
  const photo = photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photoUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} round />;

  if (editing) {
    return (
      <div className="priceedit">
        {photo}
        <b>{name}</b>
        <ActionForm name="catalogue.saveSupplierPrice" success="Cost saved" onDone={() => setEditing(false)} className="spedit" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditing(false); } }}>
          <input type="hidden" name="product_id" value={productId} />
          <input type="hidden" name="price_id" value={priceId} />
          <label>Unit cost<CostInput ref={costInput} name="unit_cost" required defaultValue={cost} className="mono" /></label>
          <button type="submit" className="primary sm">Save</button>
          <button type="button" className="sm" onClick={() => setEditing(false)}>Cancel</button>
        </ActionForm>
      </div>
    );
  }

  const marker = (
    <ActionForm innerRef={marginForm} name="catalogue.setSupplierMargin" success="Margin price updated" onError={revert} onSettled={() => setSaving(false)}>
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="price_id" value={priceId} />
      {used ? (
        <Chip tone="good"><span tabIndex={0} data-tip={hint(priceId)}>Used for margin</span></Chip>
      ) : (
        // The margin and the marker change now; the save follows. The row shows what the server says, so it cannot drift.
        <Button disabled={saving} tip={hint(priceId)} onClick={() => { choose(priceId); setSaving(true); marginForm.current?.requestSubmit(); }}>{saving ? "Saving…" : "Use for margin"}</Button>
      )}
      {locked && <span className="sr">Only supplier, so margin uses this price.</span>}
    </ActionForm>
  );

  const more = (
    <div className="spmenu" ref={menuBox}>
      <button type="button" className="ico" aria-label={`More actions for ${name}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><DotsIcon /></button>
      {menu && (
        <div className="spmenulist" role="menu">
          <button type="button" role="menuitem" className="menuitem plainitem" onClick={() => { setMenu(false); setEditing(true); }}>Edit cost</button>
          <ActionForm name="catalogue.archiveSupplierPrice" success="Price archived" onDone={() => setMenu(false)}>
            <input type="hidden" name="product_id" value={productId} />
            <input type="hidden" name="price_id" value={priceId} />
            <button type="submit" role="menuitem" className="menuitem">Archive this price</button>
          </ActionForm>
        </div>
      )}
    </div>
  );

  return (
    <QvRow fit id={priceId} label={name} href={`/suppliers/${supplierId}`} leading={photo} name={name} sub={`Updated ${updated}`}
      cols={PRICE_COLS} cells={[{ v: pct === null ? "—" : `${pct.toFixed(1)}%`, num: true, red: pct !== null && pct < 0 }]}
      figure={<>{shown}<button type="button" className="ieedit spen" data-tip="Edit cost" aria-label={`Edit cost from ${name}`} onClick={() => setEditing(true)}><PencilIcon /></button></>}
      chip={marker} action={more} />
  );
}
