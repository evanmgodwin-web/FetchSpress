"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";

export type ProductValues = {
  id?: string; name?: string; sku?: string; category_id?: string | null; subcategory_id?: string | null; gtin?: string | null; msrp?: number | string | null;
  length_value?: number | string | null; width_value?: number | string | null; height_value?: number | string | null; dimension_unit?: string; notes?: string | null;
};
type Named = { id: string; name: string };
type Subcategory = Named & { category_id: string };

const v = (x: number | string | null | undefined): string => (x === null || x === undefined ? "" : String(x));

export function ProductForm({ action, product, categories, subcategories, submitLabel }: {
  action: (formData: FormData) => Promise<{ error: string } | void>; product?: ProductValues; categories: Named[]; subcategories: Subcategory[]; submitLabel: string;
}) {
  const current = product?.subcategory_id ? `s:${product.category_id}:${product.subcategory_id}` : product?.category_id ? `b:${product.category_id}` : "";
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  // The form is submitted from here, not as a plain form action, so that a failed save leaves everything typed in place (decision 85).
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await action(new FormData(e.currentTarget));
      if (res && "error" in res) toast(res.error, { kind: "error", persistent: true });
    } catch (err) {
      // A successful save redirects, which the framework signals by throwing; let it through.
      if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
      toast("The product could not be saved. Check your connection and try again.", { kind: "error", persistent: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      {product?.id && <input type="hidden" name="id" value={product.id} />}
      <label>Name<input name="name" required defaultValue={product?.name ?? ""} maxLength={200} /></label>
      <label>SKU<input name="sku" required defaultValue={product?.sku ?? ""} maxLength={80} className="mono" /></label>
      <label>
        Category / subcategory
        <select name="category_subcategory" defaultValue={current}>
          <option value="">None</option>
          {categories.map((b) => (
            <optgroup key={b.id} label={b.name}>
              <option value={`b:${b.id}`}>{b.name} (category only)</option>
              {subcategories.filter((s) => s.category_id === b.id).map((s) => (
                <option key={s.id} value={`s:${b.id}:${s.id}`}>{b.name} › {s.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="muted small"><a href="/catalogue/categories">Manage categories and subcategories</a></span>
      </label>
      <div className="two">
        <label>MSRP<input name="msrp" inputMode="decimal" defaultValue={v(product?.msrp)} placeholder="0.00" /></label>
        <label>GTIN / barcode<input name="gtin" inputMode="numeric" defaultValue={product?.gtin ?? ""} placeholder="8, 12, 13 or 14 digits" className="mono" /></label>
      </div>
      <fieldset className="dims">
        <legend>Carton or product size (length × width × height)</legend>
        <input name="length_value" inputMode="decimal" placeholder="L" defaultValue={v(product?.length_value)} aria-label="Length" />
        <input name="width_value" inputMode="decimal" placeholder="W" defaultValue={v(product?.width_value)} aria-label="Width" />
        <input name="height_value" inputMode="decimal" placeholder="H" defaultValue={v(product?.height_value)} aria-label="Height" />
        <select name="dimension_unit" defaultValue={product?.dimension_unit ?? "mm"} aria-label="Unit">
          <option value="mm">mm</option><option value="cm">cm</option><option value="in">in</option>
        </select>
      </fieldset>
      <label>Notes<textarea name="notes" rows={3} defaultValue={product?.notes ?? ""} /></label>
      <div className="row"><button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : submitLabel}</button></div>
    </form>
  );
}
