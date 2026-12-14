"use client";

import { CostInput } from "@/components/CostInput";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Avatar } from "@/components/Avatar";
import { MARGIN_TIP } from "@/lib/margin";
import { useMargin } from "@/components/MarginPricing";

type Props = {
  productId: string;
  priceId: string;
  supplierId: string;
  photoUrl: string | null; // the supplier's contact photo, if they have one
  name: string;
  cost: string;           // current cost, already formatted (at least 2 decimals)
};

/**
 * One supplier price. The cost is read-only until Edit is pressed (the same button then becomes Save).
 * Use for margin saves by itself as soon as it is ticked, and the margin recalculates.
 */
export function SupplierPriceCard({ productId, priceId, supplierId, photoUrl, name, cost }: Props) {
  const { basis, hint, choose, revert } = useMargin();
  const ticked = basis.flagId === priceId;
  const tickLocked = basis.locked && ticked;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const costInput = useRef<HTMLInputElement>(null);
  const marginForm = useRef<HTMLFormElement>(null);

  useEffect(() => { if (editing) costInput.current?.focus(); }, [editing]);

  return (
    <div className="spcard">
      <div className="who">{photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photoUrl} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} round />}<Link href={`/suppliers/${supplierId}`}><b>{name}</b></Link></div>

      <ActionForm name="catalogue.saveSupplierPrice" success="Cost saved" onDone={() => setEditing(false)} className="stack" onKeyDown={(e) => { if (e.key === "Escape" && editing) { e.preventDefault(); setEditing(false); } }}>
        <input type="hidden" name="product_id" value={productId} />
        <input type="hidden" name="price_id" value={priceId} />
        <label>Current cost
          <CostInput key={cost} ref={costInput} name="unit_cost" required readOnly={!editing} defaultValue={cost} className={editing ? "mono" : "mono readonly"} aria-readonly={!editing} />
        </label>
        {editing ? (
          <span className="row" style={{ gap: 8 }}>
            <button key="save" type="submit" className="primary">Save</button>
            <button key="cancel" type="button" onClick={() => setEditing(false)}>Cancel</button>
          </span>
        ) : (
          <button key="edit" type="button" onClick={() => setEditing(true)}>Edit</button>
        )}
      </ActionForm>

      <ActionForm innerRef={marginForm} name="catalogue.setSupplierMargin" success="Margin price updated" onError={revert} onSettled={() => setSaving(false)}>
        <input type="hidden" name="product_id" value={productId} />
        <input type="hidden" name="price_id" value={priceId} />
        <label className="check">
          <input
            type="checkbox"
            checked={ticked}
            disabled={tickLocked || saving}
            onChange={(e) => {
              // One price is always the one in use, so a ticked box cannot be cleared; pick another price to move it.
              // The box shows what the server says (the "ticked" prop), so it can never get out of step with the margin.
              if (!e.target.checked) return;
              choose(priceId); // the margin and the boxes change now; the save follows
              setSaving(true);
              marginForm.current?.requestSubmit();
            }}
          /> Use for margin
          <span className="tip" tabIndex={0} role="note" aria-label={MARGIN_TIP} data-tip={MARGIN_TIP}>i</span>
        </label>
      </ActionForm>
      <p className="muted small" style={{ margin: 0 }}>{saving ? "Saving…" : hint(priceId)}</p>

      <ActionForm name="catalogue.archiveSupplierPrice" success="Price archived">
        <input type="hidden" name="product_id" value={productId} />
        <input type="hidden" name="price_id" value={priceId} />
        <button type="submit" className="linkbtn" aria-label={`Archive price from ${name}`}>Archive</button>
      </ActionForm>
    </div>
  );
}
