export type ProductValues = {
  id?: string; name?: string; sku?: string; brand_id?: string | null; system_id?: string | null; gtin?: string | null; msrp?: number | string | null;
  length_value?: number | string | null; width_value?: number | string | null; height_value?: number | string | null; dimension_unit?: string; notes?: string | null;
};
type Named = { id: string; name: string };
type System = Named & { brand_id: string };

const v = (x: number | string | null | undefined): string => (x === null || x === undefined ? "" : String(x));

export function ProductForm({ action, product, brands, systems, submitLabel }: {
  action: (formData: FormData) => Promise<void>; product?: ProductValues; brands: Named[]; systems: System[]; submitLabel: string;
}) {
  const current = product?.system_id ? `s:${product.brand_id}:${product.system_id}` : product?.brand_id ? `b:${product.brand_id}` : "";
  return (
    <form action={action} className="stack">
      {product?.id && <input type="hidden" name="id" value={product.id} />}
      <label>Name<input name="name" required defaultValue={product?.name ?? ""} maxLength={200} /></label>
      <label>SKU<input name="sku" required defaultValue={product?.sku ?? ""} maxLength={80} className="mono" /></label>
      <label>
        Brand / system
        <select name="brand_system" defaultValue={current}>
          <option value="">None</option>
          {brands.map((b) => (
            <optgroup key={b.id} label={b.name}>
              <option value={`b:${b.id}`}>{b.name} (brand only)</option>
              {systems.filter((s) => s.brand_id === b.id).map((s) => (
                <option key={s.id} value={`s:${b.id}:${s.id}`}>{b.name} › {s.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="muted small"><a href="/catalogue/brands">Manage brands and systems</a></span>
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
      <div className="row"><button type="submit" className="primary">{submitLabel}</button></div>
    </form>
  );
}
