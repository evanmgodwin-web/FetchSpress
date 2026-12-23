import { loadMemberships } from "@/lib/productMemberships";
import { describe, type Named, type SubNamed } from "@/lib/memberships";
import { fmtCost } from "@/lib/costInput";
import { CostInput } from "@/components/CostInput";
import type { ReactNode } from "react";
import Link from "next/link";
import { InlineEdit } from "@/components/InlineEdit";
import { ProductActions } from "@/components/ProductSelection";
import { ButtonIcon } from "@/components/ButtonIcon";
import { DuplicateProduct } from "@/components/DuplicateProduct";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { AddSupplierPriceDialog } from "@/components/AddSupplierPriceDialog";
import { SupplierCarousel } from "@/components/SupplierCarousel";
import { ActionForm } from "@/components/ActionForm";
import { MarginProvider, MarginCardBody, MarginPct } from "@/components/MarginPricing";
import { SupplierPriceCard } from "@/components/SupplierPriceCard";
import { LineChart, type LinePoint } from "@/components/LineChart";
import { BarChart } from "@/components/BarChart";
import { Chip, StatusChip } from "@/components/Chip";
import { DocumentUpload } from "@/components/DocumentUpload";
import { ImageUpload } from "@/components/ImageUpload";
import { fileSizeLabel } from "@/lib/files";
import { supplierPhotoUrls } from "@/lib/thumbs";
import { UUID_RE, fmtDate, isStatus, money, type OrderStatus } from "@/lib/format";
import { ms, todayIn } from "@/lib/forecast";
import { MARGIN_TIP, type LatestOrderLine, type PriceIn } from "@/lib/margin";
import { TREND_RANGES, trendWindow, unitBuckets, type TrendRow } from "@/lib/trends";
import { orderTotals } from "@/lib/totals";
import { requireWorkspace } from "@/lib/workspace";
import { isCovered, loadOnOrder } from "@/lib/onOrder";
import { OnOrderChip } from "@/components/OnOrderChip";
import { setProductImage } from "../image-actions";
import { addProductAttachment } from "../attachment-actions";
import { timedPage } from "@/lib/timingPage";
import { DataTable } from "@/components/DataTable";

export const dynamic = "force-dynamic";

type PriceRow = { id: string; supplier_id: string; current_unit_cost: number | string; use_for_margin: boolean; margin_flagged_at: string | null; archived_at: string | null; updated_at: string };
type LineRow = { order_id: string; quantity: number; unit_cost: number | string };
type OrderRow = { id: string; order_number: string; order_date: string; status: string; supplier_id: string; created_at: string };

const MM: Record<string, number> = { mm: 1, cm: 10, in: 25.4 };
const num = (n: number | string | null | undefined): number | null => (n === null || n === undefined || n === "" ? null : Number(n));

async function ProductPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; chart?: string; range?: string; freight?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;

  const productRes = await supabase.from("products").select("id, name, sku, category_id, subcategory_id, gtin, msrp, length_value, width_value, height_value, dimension_unit, notes, primary_image_file_id, archived_at").eq("workspace_id", ws).eq("id", id).maybeSingle();
  const product = productRes.data as { id: string; name: string; sku: string; category_id: string | null; subcategory_id: string | null; gtin: string | null; msrp: number | string | null; length_value: number | string | null; width_value: number | string | null; height_value: number | string | null; dimension_unit: string; notes: string | null; primary_image_file_id: string | null; archived_at: string | null } | null;
  if (!product) notFound();

  const [categoriesRes, subcategoriesRes, pricesRes, suppliersRes, levelRes, linesRes] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", ws).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", ws).order("sort_order"),
    supabase.from("supplier_products").select("id, supplier_id, current_unit_cost, use_for_margin, margin_flagged_at, archived_at, updated_at").eq("workspace_id", ws).eq("product_id", id).order("created_at"),
    supabase.from("suppliers").select("id, name, archived_at, contact_photo_file_id").eq("workspace_id", ws).order("name"),
    supabase.from("inventory_levels").select("cartons_on_hand, stock_status").eq("workspace_id", ws).eq("product_id", id).maybeSingle(),
    supabase.from("order_lines").select("order_id, quantity, unit_cost").eq("workspace_id", ws).eq("product_id", id).limit(2000),
  ]);
  const allPrices = (pricesRes.data ?? []) as PriceRow[];
  const prices = allPrices.filter((p) => !p.archived_at);
  const archivedPrices = allPrices.filter((p) => p.archived_at);
  const suppliers = (suppliersRes.data ?? []) as { id: string; name: string; archived_at: string | null; contact_photo_file_id: string | null }[];
  // contact photos of the suppliers that price this product, as on the supplier list
  const pricedIds = new Set(prices.map((p) => p.supplier_id));
  const photos = await supplierPhotoUrls(supabase, ws, suppliers.filter((x) => pricedIds.has(x.id)));
  const supplierName = new Map<string, string>(suppliers.map((s): [string, string] => [s.id, s.name]));
  const priced = new Set(allPrices.map((p) => p.supplier_id));
  const available = suppliers.filter((s) => !s.archived_at && !priced.has(s.id));
  const level = levelRes.error ? null : (levelRes.data as { cartons_on_hand: number; stock_status: string } | null);
  // A low product that an In production or Shipped order covers shows as On order (decision 218).
  const lowOnOrder = level && (level.stock_status === "reorder" || level.stock_status === "out") ? (await loadOnOrder(supabase, ws, [id], todayIn(workspace.timezone))).covered.get(id) : undefined;
  const msrp = num(product.msrp);
  let imageUrl: string | null = null;
  if (product.primary_image_file_id) {
    const f = await supabase.from("files").select("storage_path").eq("workspace_id", ws).eq("id", product.primary_image_file_id).maybeSingle();
    const path = (f.data as { storage_path: string } | null)?.storage_path;
    if (path) {
      const signed = await supabase.storage.from("workspace-files").createSignedUrl(path, 3600);
      imageUrl = signed.data?.signedUrl ?? null;
    }
  }
  // Attachments (files with purpose product_attachment that have not been removed).
  const attRes = await supabase.from("files").select("id, storage_path, original_name, size_bytes, created_at")
    .eq("workspace_id", ws).eq("product_id", id).eq("purpose", "product_attachment").is("removed_at", null).order("created_at", { ascending: false });
  const attachments = (attRes.error ? [] : (attRes.data ?? [])) as { id: string; storage_path: string; original_name: string; size_bytes: number; created_at: string }[];
  const attUrls = new Map<string, string>();
  if (attachments.length) {
    const signed = await supabase.storage.from("workspace-files").createSignedUrls(attachments.map((a) => a.storage_path), 3600);
    for (const r of signed.data ?? []) if (r.path && r.signedUrl) attUrls.set(r.path, r.signedUrl);
  }
  const memberships = describe((await loadMemberships(supabase, ws, [id])).get(id) ?? [], (categoriesRes.data ?? []) as Named[], (subcategoriesRes.data ?? []) as SubNamed[]);

  // Orders for this product, with the whole order's lines, freight and payments so freight per unit can be worked out.
  const myLines = (linesRes.data ?? []) as LineRow[];
  const orderIds = [...new Set(myLines.map((l) => l.order_id))];
  let orders: OrderRow[] = [];
  let orderLines: (LineRow)[] = [];
  let freight: { order_id: string; amount: number | string }[] = [];
  let pays: { order_id: string; type: string; amount: number | string; voided_at: string | null }[] = [];
  if (orderIds.length > 0) {
    const [oRes, lRes, fRes, pRes] = await Promise.all([
      supabase.from("orders").select("id, order_number, order_date, status, supplier_id, created_at").eq("workspace_id", ws).in("id", orderIds),
      supabase.from("order_lines").select("order_id, quantity, unit_cost").eq("workspace_id", ws).in("order_id", orderIds).limit(10000),
      supabase.from("order_freight_charges").select("order_id, amount").eq("workspace_id", ws).in("order_id", orderIds).limit(5000),
      supabase.from("payments").select("order_id, type, amount, voided_at").eq("workspace_id", ws).in("order_id", orderIds).limit(10000),
    ]);
    orders = (oRes.data ?? []) as OrderRow[];
    orderLines = (lRes.data ?? []) as LineRow[];
    freight = (fRes.data ?? []) as typeof freight;
    pays = (pRes.data ?? []) as typeof pays;
  }
  const orderById = new Map<string, OrderRow>(orders.map((o): [string, OrderRow] => [o.id, o]));
  type Hist = { o: OrderRow; qty: number; unit_cost: number };
  const history: Hist[] = myLines
    .map((l) => ({ o: orderById.get(l.order_id) as OrderRow, qty: l.quantity, unit_cost: Number(l.unit_cost) }))
    .filter((h) => h.o)
    .sort((a, b) => b.o.order_date.localeCompare(a.o.order_date) || b.o.created_at.localeCompare(a.o.created_at) || b.o.id.localeCompare(a.o.id));
  const counted = history.filter((h) => h.o.status !== "canceled");
  const latestH = counted[0];
  const latest: LatestOrderLine | null = latestH ? { order_id: latestH.o.id, order_number: latestH.o.order_number, supplier_id: latestH.o.supplier_id, unit_cost: latestH.unit_cost, created_at: latestH.o.created_at } : null;

  const priceIn: PriceIn[] = prices.map((p) => ({ id: p.id, supplier_id: p.supplier_id, cost: Number(p.current_unit_cost), use_for_margin: p.use_for_margin, flagged_at: p.margin_flagged_at }));
  const cost4 = new Intl.NumberFormat("en-US", { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 4 });

  // Purchase trends
  const metric = sp.chart === "price" ? "price" : "units";
  const range = TREND_RANGES.some(([k]) => k === sp.range) ? (sp.range as string) : "12m";
  const withFreight = sp.freight === "1";
  const today = todayIn(workspace.timezone);
  const freightByOrder = new Map<string, { amount: number | string }[]>();
  for (const f of freight) { const a = freightByOrder.get(f.order_id); if (a) a.push(f); else freightByOrder.set(f.order_id, [f]); }
  const paysByOrder = new Map<string, typeof pays>();
  for (const p of pays) { const a = paysByOrder.get(p.order_id); if (a) a.push(p); else paysByOrder.set(p.order_id, [p]); }
  const linesByOrder = new Map<string, LineRow[]>();
  for (const l of orderLines) { const a = linesByOrder.get(l.order_id); if (a) a.push(l); else linesByOrder.set(l.order_id, [l]); }
  const trendAll: (TrendRow & { basis: string })[] = counted.map((h) => {
    const ls = linesByOrder.get(h.o.id) ?? [];
    const t = orderTotals(ls, freightByOrder.get(h.o.id) ?? [], paysByOrder.get(h.o.id) ?? []);
    const units = ls.reduce((n, l) => n + l.quantity, 0);
    return { date: h.o.order_date, qty: h.qty, unit_cost: h.unit_cost, freight_per_unit: units ? t.charge / units : 0, label: h.o.order_number, basis: t.basis };
  });
  const { s, e } = trendWindow(trendAll, today, range);
  const inWin = trendAll.filter((r) => { const t = ms(r.date); return t >= s && t <= e; });
  const href = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const m = { chart: metric === "price" ? "price" : undefined, range: range === "12m" ? undefined : range, freight: withFreight ? "1" : undefined, ...over };
    for (const [k, v] of Object.entries(m)) if (v) q.set(k, v);
    const qs = q.toString();
    return `/catalogue/${id}${qs ? `?${qs}#trends` : "#trends"}`;
  };

  let chart: ReactNode = null;
  let foot = "";
  if (inWin.length > 0 && metric === "units") {
    const buckets = unitBuckets(inWin, s, e);
    chart = <BarChart buckets={buckets} label="Units purchased over time" currency={cur} plain />;
    const tot = inWin.reduce((n, r) => n + r.qty, 0);
    foot = `${tot.toLocaleString("en-US")} units across ${inWin.length} order${inWin.length === 1 ? "" : "s"}`;
  } else if (inWin.length > 0) {
    const sorted = [...inWin].sort((a, b) => a.date.localeCompare(b.date));
    const pts: LinePoint[] = sorted.map((r) => {
      const y = r.unit_cost + (withFreight ? r.freight_per_unit : 0);
      return { t: ms(r.date), y, label: cost4.format(y), tip: `${r.label} · ${fmtDate(r.date)} · ${cost4.format(y)}${withFreight ? ` (${cost4.format(r.unit_cost)} + ${cost4.format(r.freight_per_unit)} freight per unit)` : ""}` };
    });
    chart = <LineChart points={pts} s={s} e={e} label="Unit price over time" currency={cur} />;
    const ys = pts.map((p) => p.y);
    const nf = sorted.filter((r) => (r as { basis?: string }).basis === "unrecorded").length;
    foot = `Latest ${cost4.format(ys[ys.length - 1])} · Low ${cost4.format(Math.min(...ys))} · High ${cost4.format(Math.max(...ys))} · ${pts.length} order${pts.length === 1 ? "" : "s"}`;
    if (withFreight && nf) foot += `. ${nf} order${nf === 1 ? " has" : "s have"} no freight recorded, so ${nf === 1 ? "it adds" : "they add"} no freight.`;
  }

  const dims = [product.length_value, product.width_value, product.height_value].map(num);
  const hasDims = dims.every((d) => d !== null);
  const fmtN = (n: number) => String(Math.round(n * 100) / 100);
  const dimText = hasDims ? `${dims.map((d) => fmtN(d as number)).join(" × ")} ${product.dimension_unit}` : null;
  const dimMm = hasDims && product.dimension_unit !== "mm" ? `${dims.map((d) => Math.round((d as number) * (MM[product.dimension_unit] ?? 1))).join(" × ")} mm` : null;

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{product.name}{product.archived_at && <> <Chip>Archived</Chip></>}</h1>
          <p className="muted"><span className="mono">{product.sku}</span>{level && <> · <Link href="/inventory">{level.cartons_on_hand} carton{level.cartons_on_hand === 1 ? "" : "s"} on hand</Link></>}{level && isCovered(lowOnOrder) && <> · <OnOrderChip o={lowOnOrder} out={level.cartons_on_hand <= 0} /></>}</p>
        </div>
        <div className="row">
          <Link className="btn primary" href={`/orders/new?product=${id}`}><ButtonIcon name="neworder" />New order</Link>
          <Link className="btn" href={`/catalogue/${id}/edit`}><ButtonIcon name="edit" />Edit product</Link>
          <DuplicateProduct id={id} has={{ name: true, image: !!product.primary_image_file_id, categories: memberships.length > 0, msrp: msrp !== null, suppliers: prices.length > 0 }} />
          <ProductActions id={id} name={product.name} archived={!!product.archived_at} />
          <Link className="btn" href="/catalogue"><ButtonIcon name="back" />Back to catalogue</Link>
        </div>
      </div>
      {sp.error && <p className="alert" role="alert">{sp.error}</p>}

      <MarginProvider prices={priceIn} latest={latest} names={Object.fromEntries(supplierName)} msrp={msrp} currency={cur}>
      <div className="cols rev">
        <div className="stack">
          <section className="card">
            <header><h3>Supplier prices</h3>
              <AddSupplierPriceDialog>
                <ActionForm name="catalogue.addSupplierPrice" success="Supplier price added" reset className="stack" guard>
                  <input type="hidden" name="product_id" value={id} />
                  {available.length > 0 && (
                    <label>Existing supplier
                      <select name="supplier_id" defaultValue="">
                        <option value="">Choose supplier</option>
                        {available.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                  )}
                  <label>{available.length > 0 ? "Or a new supplier" : "New supplier name"}<input name="new_supplier" maxLength={200} placeholder="Company name" /></label>
                  <label>Unit cost<CostInput name="unit_cost" placeholder="e.g. 8.40" required className="mono" /></label>
                  <label className="check"><input type="checkbox" name="use_for_margin" defaultChecked={prices.length === 0} disabled={prices.length === 0} /> Use for margin <span className="tip" tabIndex={0} role="note" aria-label={MARGIN_TIP} data-tip={MARGIN_TIP}>i</span></label>
                  {prices.length === 0 && <input type="hidden" name="use_for_margin" value="on" />}
                  <p className="muted small" style={{ margin: 0 }}>{prices.length === 0 ? "This is the first supplier price for this product, so it is always used for margin. You can choose a different one once there is more than one." : "Only one supplier price is used for margin. Ticking this replaces the one in use now."}</p>
                  <button type="submit" className="primary">Add price</button>
                </ActionForm>
              </AddSupplierPriceDialog>
            </header>
            {prices.length === 0 ? <p className="muted">No supplier prices yet.</p> : (
              <SupplierCarousel count={prices.length}>
                {prices.map((p) => (
                  <SupplierPriceCard
                    key={p.id}
                    productId={id}
                    priceId={p.id}
                    supplierId={p.supplier_id}
                    photoUrl={photos.get(p.supplier_id) ?? null}
                    name={supplierName.get(p.supplier_id) ?? "Supplier"}
                    cost={fmtCost(Number(p.current_unit_cost))}
                    updated={fmtDate(new Date(p.updated_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))}
                  />
                ))}
              </SupplierCarousel>
            )}
            {archivedPrices.length > 0 && (
              <details className="more">
                <summary>Archived prices ({archivedPrices.length})</summary>
                <ul className="plain">
                  {archivedPrices.map((p) => (
                    <li key={p.id}>
                      <span>{supplierName.get(p.supplier_id) ?? "Supplier"} <span className="muted small">{cost4.format(Number(p.current_unit_cost))}</span></span>
                      <ActionForm name="catalogue.reactivateSupplierPrice" success="Price reactivated">
                        <input type="hidden" name="product_id" value={id} />
                        <input type="hidden" name="price_id" value={p.id} />
                        <button type="submit">Reactivate</button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section className="card">
            <header><h3>Order history</h3></header>
            {history.length === 0 ? <p className="empty">This product has not been ordered yet.</p> : (
              <DataTable className="otable hist">
                  <thead><tr><th>Order</th><th>Date</th><th>Supplier</th><th className="num">Qty</th><th className="num">Unit cost</th><th>Status</th></tr></thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.o.id}>
                        <td><Link className="rowlink" href={`/orders/${h.o.id}`}><b>{h.o.order_number}</b></Link>{latestH && h.o.id === latestH.o.id && <Chip style={{ marginLeft: 6 }}>Latest</Chip>}</td>
                        <td>{fmtDate(h.o.order_date)}</td>
                        <td>{supplierName.get(h.o.supplier_id) ?? "—"}</td>
                        <td className="num">{h.qty.toLocaleString("en-US")}</td>
                        <td className="num mono">{cost4.format(h.unit_cost)}</td>
                        <td>{isStatus(h.o.status) && <StatusChip status={h.o.status as OrderStatus} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
            )}
          </section>
        </div>
        <div className="stack">
          <section className="card phero" aria-label="Product image">
            {imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl} alt={product.name} />
            ) : (
              <div className="noimg"><Avatar name={product.name} /><span>No product image yet</span></div>
            )}
            <div className="row pheroctl">
              <ImageUpload allowPaste workspaceId={ws} onUploaded={setProductImage.bind(null, id)} label={imageUrl ? "Replace image" : "Add image"} />
              {imageUrl && <ActionForm name="catalogue.removeImage" success="Image removed"><input type="hidden" name="id" value={id} /><button type="submit" className="linkbtn">Remove</button></ActionForm>}
            </div>
          </section>

          <section className="card">
            <header><h3>Margin</h3></header>
            <MarginCardBody />
          </section>

          <section className="card">
            <header><h3>Details</h3></header>
            <dl className="kv">
              <dt>MSRP</dt><dd>{msrp === null ? "—" : money(msrp, cur)}</dd>
              <dt>Margin</dt><dd><MarginPct /></dd>
              <dt>Categories</dt><dd>{memberships.length === 0 ? "—" : <span className="tags">{memberships.map((d) => <Chip key={d.key}>{d.label}</Chip>)}</span>}</dd>
              <dt>GTIN</dt><dd className="mono">{product.gtin ?? "—"}</dd>
              <dt>Cartons on hand</dt><dd>{level ? level.cartons_on_hand : "—"}</dd>
              <dt>Size (L × W × H)</dt><dd>{dimText ? <>{dimText}{dimMm && <span className="muted small"> ({dimMm})</span>}</> : "—"}</dd>
            </dl>
          </section>

          <section className="card" id="notes">
            <header><h3>Notes</h3></header>
            <dl className="kv ie-kv one">
              <InlineEdit label="Notes" hideLabel action="catalogue.setNotes" success="Notes saved" hidden={{ id }} field={<textarea name="notes" rows={5} maxLength={5000} defaultValue={product.notes ?? ""} aria-label="Notes" />}>
                {product.notes ? <span className="notetext">{product.notes}</span> : <span className="muted">No notes yet. Use the pencil to add one.</span>}
              </InlineEdit>
            </dl>
          </section>

          <section className="card" id="attachments">
            <header><h3>Attachments</h3></header>
            {attachments.length === 0 ? <p className="muted" style={{ marginTop: 0 }}>No attachments yet.</p> : (
              <ul className="doclist">
                {attachments.map((a) => (
                  <li key={a.id}>
                    <span className="dname">
                      {attUrls.get(a.storage_path) ? <a href={attUrls.get(a.storage_path)} target="_blank" rel="noopener noreferrer">{a.original_name}</a> : a.original_name}
                      <span className="small muted" style={{ display: "block" }}>{fileSizeLabel(Number(a.size_bytes))} · {fmtDate(new Date(a.created_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))}</span>
                    </span>
                    <ActionForm name="catalogue.removeAttachment" success="Attachment removed"><input type="hidden" name="product_id" value={id} /><input type="hidden" name="file_id" value={a.id} /><button type="submit" className="linkbtn">Remove</button></ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <DocumentUpload workspaceId={ws} onUploaded={addProductAttachment.bind(null, id)} withType={false} buttonLabel="Add attachment" />
          </section>
        </div>
      </div>
      </MarginProvider>

      <section className="card chart" id="trends" style={{ marginTop: 16 }}>
        <header>
          <h3>Purchase trends</h3>
          <div className="seg" role="group" aria-label="Chart">
            <Link href={href({ chart: undefined })} className={metric === "units" ? "on" : undefined}>Units purchased</Link>
            <Link href={href({ chart: "price" })} className={metric === "price" ? "on" : undefined}>Unit price</Link>
          </div>
        </header>
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <div className="seg scrollx" role="group" aria-label="Period">
            {TREND_RANGES.map(([k, v]) => <Link key={k} href={href({ range: k === "12m" ? undefined : k })} className={range === k ? "on" : undefined}>{v}</Link>)}
          </div>
          {metric === "price" && (
            <div className="seg" role="group" aria-label="Freight">
              <Link href={href({ freight: undefined })} className={!withFreight ? "on" : undefined}>Without freight</Link>
              <Link href={href({ freight: "1" })} className={withFreight ? "on" : undefined}>With freight</Link>
            </div>
          )}
        </div>
        {chart ? <>{chart}<div className="small muted" style={{ marginTop: 8 }}>{foot}</div></> : <div className="empty">No orders of this product {range === "all" ? "yet" : "in this period"}.</div>}
        <p className="muted small" style={{ marginBottom: 0 }}>
          Canceled orders are left out.{metric === "price" && " Each marker is one order at its unit cost."}
          {metric === "price" && withFreight && " Freight per unit is the order's total freight, express and ocean together, divided by all units on that order."}
        </p>
      </section>
    </>
  );
}

export default timedPage("product", ProductPage);
