"use client";

import { CostInput } from "@/components/CostInput";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Avatar } from "@/components/Avatar";
import { marginPct } from "@/lib/margin";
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

const StarIcon = () => (
  <svg className="bi" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8z" /></svg>
);
const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M13.5 6.5l4 4" /></svg>
);
const DotsIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
);

/**
 * One supplier price (decision 171). The cost is large and read-only; a pencil beside it edits it in place (Enter saves, Esc cancels).
 * The margin at this price is shown on every card so suppliers can be compared. The chosen supplier carries a "Used for margin"
 * marker; the others have a "Use for margin" button, which saves by itself and recalculates the margin. Archive lives in the "..." menu.
 */
export function SupplierPriceCard({ productId, priceId, supplierId, photoUrl, name, cost, updated }: Props) {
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

  return (
    <div className={`spcard v2${used ? " on" : ""}`}>
      <div className="sptop">
        <div className="who">{photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photoUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} round />}<Link href={`/suppliers/${supplierId}`}><b>{name}</b></Link></div>
        <div className="spmenu" ref={menuBox}>
          <button type="button" className="ico" aria-label={`More actions for ${name}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><DotsIcon /></button>
          {menu && (
            <div className="spmenulist" role="menu">
              <ActionForm name="catalogue.archiveSupplierPrice" success="Price archived" onDone={() => setMenu(false)}>
                <input type="hidden" name="product_id" value={productId} />
                <input type="hidden" name="price_id" value={priceId} />
                <button type="submit" role="menuitem" className="menuitem">Archive this price</button>
              </ActionForm>
            </div>
          )}
        </div>
      </div>

      {editing ? (
        <ActionForm name="catalogue.saveSupplierPrice" success="Cost saved" onDone={() => setEditing(false)} className="spedit" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditing(false); } }}>
          <input type="hidden" name="product_id" value={productId} />
          <input type="hidden" name="price_id" value={priceId} />
          <label>Unit cost<CostInput ref={costInput} name="unit_cost" required defaultValue={cost} className="mono" /></label>
          <span className="row" style={{ gap: 8 }}>
            <button type="submit" className="primary sm">Save</button>
            <button type="button" className="sm" onClick={() => setEditing(false)}>Cancel</button>
          </span>
        </ActionForm>
      ) : (
        <div className="spcost">
          <span className="big mono">{shown}</span>
          <span className="muted small">per unit</span>
          <button type="button" className="ieedit spen" data-tip="Edit cost" aria-label={`Edit cost from ${name}`} onClick={() => setEditing(true)}><PencilIcon /></button>
        </div>
      )}

      <div className="spmargin"><span className={`pct${pct !== null && pct < 0 ? " bad" : ""}`}>{pct === null ? "—" : `${pct.toFixed(1)}%`}</span><span className="muted small">{pct === null && msrp === null ? "add an MSRP to see margin" : "margin at this price"}</span></div>

      <ActionForm innerRef={marginForm} name="catalogue.setSupplierMargin" success="Margin price updated" onError={revert} onSettled={() => setSaving(false)}>
        <input type="hidden" name="product_id" value={productId} />
        <input type="hidden" name="price_id" value={priceId} />
        {used ? (
          <span className="spused" tabIndex={0} data-tip={hint(priceId)}><StarIcon /> Used for margin</span>
        ) : (
          <button
            type="button"
            className="setuse"
            disabled={saving}
            data-tip={hint(priceId)}
            onClick={() => {
              // The margin and the marker change now; the save follows. The box shows what the server says, so it cannot drift.
              choose(priceId);
              setSaving(true);
              marginForm.current?.requestSubmit();
            }}
          ><StarIcon />{saving ? "Saving…" : "Use for margin"}</button>
        )}
        {locked && <span className="sr">Only supplier, so margin uses this price.</span>}
      </ActionForm>

      <p className="spfoot muted small">Updated {updated}</p>
    </div>
  );
}
