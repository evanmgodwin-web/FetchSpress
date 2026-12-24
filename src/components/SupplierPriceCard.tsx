"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { ButtonIcon } from "@/components/ButtonIcon";
import { Chip } from "@/components/Chip";
import { CostInput } from "@/components/CostInput";
import { useMargin } from "@/components/MarginPricing";
import { MoreMenu } from "@/components/MoreMenu";
import { marginPct } from "@/lib/margin";

type Props = {
  productId: string;
  priceId: string;
  supplierId: string;
  photoUrl: string | null; // the supplier's contact photo, if they have one
  name: string;
  cost: string;           // current cost, already formatted (at least 2 decimals)
  updated: string;        // when the price last changed, already formatted
};

/**
 * One supplier price on the product page (decisions 171, 271 and 272): the supplier card from the supplier list, holding only what matters
 * for a price. Unit cost is the big figure, with the margin at that price and the margin choice underneath. The supplier used for margin
 * carries that label; the others have a "Use for margin" button, which saves by itself. Edit cost and Archive are in the overflow menu.
 */
export function SupplierPriceCard({ productId, priceId, supplierId, photoUrl, name, cost, updated }: Props) {
  const { basis, hint, choose, revert, msrp, currency } = useMargin();
  const used = basis.flagId === priceId;
  const locked = basis.locked && used;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const costInput = useRef<HTMLInputElement>(null);
  const marginForm = useRef<HTMLFormElement>(null);

  useEffect(() => { if (editing) costInput.current?.focus(); }, [editing]);

  const n = Number(cost);
  const shown = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
  const pct = marginPct(msrp, n);

  return (
    <div className="scard pcost">
      <div className="stop">
        {photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photoUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} round />}
        <span className="sct small muted">Updated {updated}</span>
        <MoreMenu label={`More actions for ${name}`} closeOnPick>
          <button type="button" onClick={() => setEditing(true)}><ButtonIcon name="edit" />Edit cost</button>
          <ActionForm name="catalogue.archiveSupplierPrice" success="Price archived">
            <input type="hidden" name="product_id" value={productId} />
            <input type="hidden" name="price_id" value={priceId} />
            <button type="submit"><ButtonIcon name="archive" />Archive this price</button>
          </ActionForm>
        </MoreMenu>
      </div>
      <Link className="snm" href={`/suppliers/${supplierId}`}>{name}</Link>
      <div className="sspend">
        <span className="small muted">Unit cost</span>
        {editing ? (
          <ActionForm name="catalogue.saveSupplierPrice" success="Cost saved" onDone={() => setEditing(false)} className="spedit" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditing(false); } }}>
            <input type="hidden" name="product_id" value={productId} />
            <input type="hidden" name="price_id" value={priceId} />
            <CostInput ref={costInput} name="unit_cost" defaultValue={cost} required className="mono" aria-label={`Unit cost from ${name}`} />
            <button type="submit" className="primary">Save</button>
            <button type="button" onClick={() => setEditing(false)}>Cancel</button>
          </ActionForm>
        ) : <b className="sbig">{shown}</b>}
      </div>
      <div className="sfoot">
        <div><span className="small muted">Margin</span><b className={pct !== null && pct < 0 ? "neg" : undefined}>{pct === null ? "—" : `${pct.toFixed(1)}%`}</b></div>
        <div>
          <ActionForm innerRef={marginForm} name="catalogue.setSupplierMargin" success="Margin price updated" onError={revert} onSettled={() => setSaving(false)}>
            <input type="hidden" name="product_id" value={productId} />
            <input type="hidden" name="price_id" value={priceId} />
            {used ? (
              <Chip tone="good"><span tabIndex={0} data-tip={hint(priceId)}>Used for margin</span></Chip>
            ) : (
              // The margin and the marker change now; the save follows. The card shows what the server says, so it cannot drift.
              <Button disabled={saving} tip={hint(priceId)} onClick={() => { choose(priceId); setSaving(true); marginForm.current?.requestSubmit(); }}>{saving ? "Saving…" : "Use for margin"}</Button>
            )}
            {locked && <span className="sr">Only supplier, so margin uses this price.</span>}
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
