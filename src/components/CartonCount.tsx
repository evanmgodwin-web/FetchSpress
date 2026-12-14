"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";

/**
 * The cartons-on-hand number on the Inventory list, editable in place (decisions 127 and 134): a pencil appears beside the
 * number on hover (always on a phone, and on keyboard focus). It opens a small box with Save and Cancel; Enter saves, Esc cancels.
 * Use it for opening stock when a business starts, or to correct the count after a recount.
 */
export function CartonCount({ productId, productName, cartons, hasHistory }: { productId: string; productName: string; cartons: number; hasHistory: boolean }) {
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing) box.current?.querySelector<HTMLInputElement>("input[name=cartons]")?.select();
  }, [editing]);

  if (!editing) {
    return (
      <div className="ie ccount">
        <button type="button" className="ieedit" data-tip={hasHistory ? "Correct the count" : "Enter opening stock"} aria-label={`${hasHistory ? "Correct" : "Set"} cartons on hand for ${productName}`} onClick={() => setEditing(true)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M14.5 7.5l2 2" /></svg>
        </button>
        <b className="bigno">{cartons}</b>
      </div>
    );
  }
  return (
    <div ref={box} className="ccount editing">
      <ActionForm
        name="inventory.setCartons" className="ccform" onDone={() => setEditing(false)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(false); } }}
      >
        <input type="hidden" name="product_id" value={productId} />
        <input name="cartons" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={4} defaultValue={String(cartons)} aria-label={`Cartons on hand for ${productName}`} className="ccin"
          onInput={(e) => { e.currentTarget.value = e.currentTarget.value.replace(/\D/g, ""); }} />
        <button type="submit" className="primary sm">Save</button>
        <button type="button" className="sm" onClick={() => setEditing(false)}>Cancel</button>
      </ActionForm>
    </div>
  );
}
