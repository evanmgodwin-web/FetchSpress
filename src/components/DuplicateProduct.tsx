"use client";

import { ButtonIcon } from "@/components/ButtonIcon";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { copyHref, type CopyKey, type CopyPicks } from "@/lib/duplicateProduct";

/**
 * "Duplicate" on a product's page (decision 168): choose what to copy, then the New product form opens with it filled in.
 * Only things the product actually has are offered. SKU and barcode are never copied (each must be unique).
 */
export function DuplicateProduct({ id, has }: { id: string; has: Record<CopyKey, boolean> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<CopyPicks>({ name: true, image: has.image, categories: has.categories, msrp: has.msrp, suppliers: has.suppliers });
  const rows: [CopyKey, string][] = [["name", "Name"], ["image", "Image"], ["categories", "Categories"], ["msrp", "MSRP"], ["suppliers", "Suppliers and their prices"]];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}><ButtonIcon name="duplicate" />Duplicate</button>
      <ConfirmDialog open={open} heading="Duplicate this product" confirmLabel="Create copy" onCancel={() => setOpen(false)} onConfirm={() => { setOpen(false); router.push(copyHref(id, picks)); }}>
        <p className="muted" style={{ marginTop: 0 }}>Choose what to copy into the new product. You will enter its SKU next; the barcode is not copied.</p>
        <div className="stack" style={{ gap: 6 }}>
          {rows.map(([k, label]) => (
            <label key={k} className="row" style={{ gap: 8, flexWrap: "nowrap", opacity: has[k] ? 1 : 0.5 }}>
              <input type="checkbox" checked={picks[k] && has[k]} disabled={!has[k]} onChange={(e) => setPicks((p) => ({ ...p, [k]: e.target.checked }))} />
              <span>{label}{!has[k] && <span className="muted small"> · none to copy</span>}</span>
            </label>
          ))}
        </div>
      </ConfirmDialog>
    </>
  );
}
