import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Avatar } from "@/components/Avatar";
import { BarChart } from "@/components/BarChart";
import { ButtonIcon } from "@/components/ButtonIcon";
import { Chip, StatusChip } from "@/components/Chip";
import { CostInput } from "@/components/CostInput";
import { FoldList, type FoldRow, type FoldSort } from "@/components/FoldList";
import { FormDialog, OpenDialogButton, OpenDialogItem } from "@/components/FormDialog";
import { InlineEdit } from "@/components/InlineEdit";
import { ShippingTimeFields } from "@/components/ShippingTimeFields";
import { ZERO_SHIP_NOTE } from "@/lib/shipping";
import { transitTimes, type CycleSource } from "@/lib/orderBoard";
import { MoreMenu } from "@/components/MoreMenu";
import { PageSection } from "@/components/PageSection";
import { PriceBookPicker } from "@/components/PriceBookPicker";
import { QvRow, type RowCol } from "@/components/QvList";
import { NotesSection } from "@/components/NotesSection";
import { loadNoteExtras } from "@/lib/noteData";
import { SectionTabs } from "@/components/SectionTabs";
import { PaneCrumbs, PaneHero, PaneStats, type PaneModel } from "@/components/SidePane";
import { TrendsChart } from "@/components/TrendsChart";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { fmtCost } from "@/lib/costInput";
import { averageCycle, averageCycleLabel, daysBetween, ms, todayIn } from "@/lib/forecast";
import { UUID_RE, fmtDate, money } from "@/lib/format";
import { searchText } from "@/lib/liveSearch";
import { marginPct } from "@/lib/margin";
import { loadOrdersPage, loadShippingSettings } from "@/lib/orderData";
import { chunk } from "@/lib/paging";
import { productImageUrls, supplierPhotoUrls } from "@/lib/thumbs";
import { TREND_RANGES, orderValue, valueBuckets, trendWindow, unitBuckets } from "@/lib/trends";
import { timedPage } from "@/lib/timingPage";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

type Supplier = {
  id: string; name: string; contact_name: string | null; email: string | null; phone: string | null; whatsapp: string | null; address: string | null;
  notes: string | null; default_production_days: number | null; archived_at: string | null; contact_photo_file_id: string | null;
};
type PriceRow = { id: string; product_id: string; current_unit_cost: number | string };
type ProductRow = { id: string; name: string; sku: string; gtin: string | null; msrp: number | string | null; primary_image_file_id: string | null; archived_at: string | null };

const ORDER_LIMIT = 200;
const ORDERS_SHOWN = 3;
const SORTS: FoldSort[] = [
  { value: "name", label: "Name A to Z", key: "name", dir: "asc" },
  { value: "cost-up", label: "Lowest cost", key: "cost", dir: "asc" },
  { value: "cost-down", label: "Highest cost", key: "cost", dir: "desc" },
  { value: "margin", label: "Lowest margin", key: "margin", dir: "asc" },
  { value: "ordered", label: "Recently ordered", key: "ordered", dir: "desc" },
];

async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; chart?: string; range?: string; freight?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { error } = sp;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;
  const { data } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, whatsapp, address, notes, default_production_days, archived_at, contact_photo_file_id").eq("workspace_id", ws).eq("id", id).maybeSingle();
  const supplier = data as Supplier | null;
  if (!supplier) notFound();
  const today = todayIn(workspace.timezone);
  // Read apart from the supplier itself, so the page still opens before the database update that adds it (decision 297).
  const shipping = (await loadShippingSettings(supabase, ws)).find((s) => s.id === supplier.id) ?? { id: supplier.id, default_ship_days: null, use_actual_shipping: true };

  const [photos, history, deliveredRes, spendRes, pricesRes] = await Promise.all([
    supplierPhotoUrls(supabase, ws, [{ id: supplier.id, contact_photo_file_id: supplier.contact_photo_file_id }]),
    loadOrdersPage(supabase, ws, { supplierId: id, limit: ORDER_LIMIT }),
    supabase.from("orders").select("supplier_id, order_date, cycle_started_on, production_done_on, delivered_on, status").eq("workspace_id", ws).eq("supplier_id", id).or("status.eq.delivered,production_done_on.not.is.null").limit(5000),
    supabase.rpc("supplier_spend", { p_workspace: ws, p_supplier_ids: [id] }),
    supabase.from("supplier_products").select("id, product_id, current_unit_cost").eq("workspace_id", ws).eq("supplier_id", id).is("archived_at", null).limit(1000),
  ]);
  const photoUrl = photos.get(supplier.id) ?? null;
  const avgCycle = averageCycle((deliveredRes.data ?? []) as { order_date: string; cycle_started_on: string | null; production_done_on: string | null; delivered_on: string | null; status: string }[]);
  const transit = transitTimes([shipping], (deliveredRes.data ?? []) as CycleSource[]).get(supplier.id) ?? null;
  // What its delivered orders have really taken to arrive, whether or not estimates use it (decision 302).
  const avgShip = transitTimes([{ id: supplier.id, default_ship_days: null, use_actual_shipping: true }], (deliveredRes.data ?? []) as CycleSource[]).get(supplier.id) ?? null;
  const spent = spendRes.error ? null : Number(((spendRes.data ?? []) as { spend: number | string }[])[0]?.spend ?? 0);

  // The price book: this supplier's current prices, with each product, when it was last ordered from them and anyone cheaper.
  const prices = (pricesRes.data ?? []) as PriceRow[];
  const productIds = prices.map((p) => p.product_id);
  const [productParts, otherParts] = await Promise.all([
    Promise.all(chunk(productIds, 100).map((ids) => supabase.from("products").select("id, name, sku, gtin, msrp, primary_image_file_id, archived_at").eq("workspace_id", ws).in("id", ids))),
    Promise.all(chunk(productIds, 100).map((ids) => supabase.from("supplier_products").select("product_id, supplier_id, current_unit_cost").eq("workspace_id", ws).neq("supplier_id", id).is("archived_at", null).in("product_id", ids))),
  ]);
  const products = new Map<string, ProductRow>(productParts.flatMap((r) => (r.data ?? []) as ProductRow[]).map((p): [string, ProductRow] => [p.id, p]));
  const images = await productImageUrls(supabase, ws, [...products.values()]);
  const others = otherParts.flatMap((r) => (r.data ?? []) as { product_id: string; supplier_id: string; current_unit_cost: number | string }[]);
  const otherSuppliers = new Map<string, string>();
  if (others.length) {
    const res = await supabase.from("suppliers").select("id, name").eq("workspace_id", ws).is("archived_at", null);
    for (const s of (res.data ?? []) as { id: string; name: string }[]) otherSuppliers.set(s.id, s.name);
  }
  const cheapest = new Map<string, { cost: number; name: string }>();
  for (const o of others) {
    const name = otherSuppliers.get(o.supplier_id);
    const cost = Number(o.current_unit_cost);
    const best = cheapest.get(o.product_id);
    if (name && (!best || cost < best.cost)) cheapest.set(o.product_id, { cost, name });
  }
  const orderDate = new Map(history.orders.filter((o) => o.status !== "canceled").map((o): [string, string] => [o.id, o.order_date]));
  const lastOrdered = new Map<string, string>();
  const lineParts = await Promise.all(chunk([...orderDate.keys()], 50).map((ids) => supabase.from("order_lines").select("order_id, product_id, quantity").eq("workspace_id", ws).in("order_id", ids).limit(1000)));
  const units = new Map<string, number>();
  for (const l of lineParts.flatMap((r) => (r.data ?? []) as { order_id: string; product_id: string; quantity: number }[])) {
    units.set(l.order_id, (units.get(l.order_id) ?? 0) + l.quantity);
    const d = orderDate.get(l.order_id) as string;
    if (d > (lastOrdered.get(l.product_id) ?? "")) lastOrdered.set(l.product_id, d);
  }

  const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const MSRP: RowCol = { head: "MSRP", w: 80 };
  const MARGIN: RowCol = { head: "Margin", w: 70 };
  const LAST: RowCol = { head: "Last ordered", w: 110 };
  const PAID: RowCol = { head: "Paid", w: 90 };
  const BAL: RowCol = { head: "Balance", w: 90 };

  const book = prices.flatMap((p) => { const product = products.get(p.product_id); return product ? [{ price: p, product }] : []; });
  const priceRows: FoldRow[] = book.map(({ price, product }) => {
    const cost = Number(price.current_unit_cost);
    const msrp = product.msrp === null ? null : Number(product.msrp);
    const pct = marginPct(msrp, cost);
    const margin = pct === null ? "—" : `${pct.toFixed(1)}%`;
    const best = cheapest.get(product.id);
    const note = best && best.cost < cost ? `${exact.format(cost - best.cost)} cheaper from ${best.name}` : null;
    const last = lastOrdered.get(product.id) ?? null;
    return {
      id: price.id,
      search: searchText(product.name, product.sku, product.gtin),
      keys: { name: product.name, cost, margin: pct, ordered: last },
      node: (
        <QvRow fit id={price.id} label={product.name} href={`/catalogue/${product.id}`} name={product.name}
          leading={images.get(product.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(product.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={product.name} />}
          sub={note ?? `${margin} margin`} fullSub={<><span className="mono">{product.sku}</span>{note && ` · ${note}`}{product.archived_at && " · archived"}</>}
          cols={[MSRP, MARGIN, LAST]} cells={[{ v: msrp === null ? "—" : money(msrp, cur), num: true }, { v: margin, num: true, red: pct !== null && pct < 0 }, { v: last ? fmtDate(last) : <span className="muted">Never</span>, num: true }]}
          figure={exact.format(cost)}
          action={<>
            <MoreMenu label={`More actions for ${product.name}`} closeOnPick>
              <OpenDialogItem dialog={`price-${price.id}`}><ButtonIcon name="edit" />Edit cost</OpenDialogItem>
              <Link className="mitem" href={`/orders/new?product=${product.id}`}><ButtonIcon name="neworder" />Order this product</Link>
              <ActionForm name="catalogue.archiveSupplierPrice" success="Removed from the price book">
                <input type="hidden" name="product_id" value={product.id} />
                <input type="hidden" name="price_id" value={price.id} />
                <input type="hidden" name="from_supplier" value={id} />
                <button type="submit" className="danger"><ButtonIcon name="delete" />Remove from price book</button>
              </ActionForm>
            </MoreMenu>
            <FormDialog id={`price-${price.id}`} heading={`Cost of ${product.name}`}>
              <ActionForm name="catalogue.saveSupplierPrice" success="Cost saved" guard className="stack">
                <input type="hidden" name="product_id" value={product.id} />
                <input type="hidden" name="price_id" value={price.id} />
                <input type="hidden" name="from_supplier" value={id} />
                <label className="field"><span>Unit cost</span><CostInput name="unit_cost" defaultValue={fmtCost(cost)} required className="mono" /></label>
                <button type="submit" className="primary">Save</button>
              </ActionForm>
            </FormDialog>
          </>} />
      ),
    };
  });

  const orderRows: FoldRow[] = history.orders.map((o) => {
    const balance = o.status === "canceled" ? "—" : `${money(Math.abs(o.totals.net), cur)}${o.totals.net < 0 ? " credit" : ""}`;
    const when = o.status === "delivered" && o.delivered_on ? `delivered ${fmtDate(o.delivered_on)}` : o.production_ends_on && o.status !== "pending" && o.status !== "canceled" ? `ships ${fmtDate(o.production_ends_on)}` : null;
    return {
      id: o.id,
      search: searchText(o.order_number, o.status.replace(/_/g, " "), o.order_date, fmtDate(o.order_date)),
      node: (
        <QvRow fit id={o.id} label={o.order_number} href={`/orders/${o.id}`} leading={<Avatar name="PO" />} name={o.order_number}
          sub={`${fmtDate(o.order_date)}${when ? ` · ${when}` : ""}`}
          cols={[PAID, BAL]} cells={[{ v: money(o.totals.paid, cur), num: true }, { v: balance, num: true }]}
          figure={money(o.totals.grand, cur)} chip={<StatusChip status={o.status} />} />
      ),
    };
  });

  const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
  // Purchase trends (decision 277): units and ordered value by order date, from the orders loaded above.
  const metric = sp.chart === "values" ? "values" : "units";
  const range = TREND_RANGES.some(([k]) => k === sp.range) ? (sp.range as string) : "12m";
  const withFreight = sp.freight === "1";
  const counted = history.orders.filter((o) => o.status !== "canceled");
  // Order values sit where production started or the first payment fell, not on the order date (decision 278).
  const payParts = metric === "values"
    ? await Promise.all(chunk(counted.map((o) => o.id), 50).map((ids) => supabase.from("payments").select("order_id, type, amount, payment_date, voided_at").eq("workspace_id", ws).in("order_id", ids).limit(1000)))
    : [];
  const pays = new Map<string, { type: string; amount: number | string; payment_date: string; voided_at: string | null }[]>();
  for (const p of payParts.flatMap((r) => (r.data ?? []) as { order_id: string; type: string; amount: number | string; payment_date: string; voided_at: string | null }[])) {
    const list = pays.get(p.order_id);
    if (list) list.push(p); else pays.set(p.order_id, [p]);
  }
  const charted = counted.map((o) => ({ o, ...(metric === "values" ? orderValue(o, pays.get(o.id) ?? [], withFreight) : { date: o.order_date, value: 0, open: 0 }) }));
  const { s, e } = trendWindow(charted, today, range);
  const inWin = charted.filter((r) => { const t = ms(r.date); return t >= s && t <= e; });
  const href = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const m = { chart: metric === "values" ? "values" : undefined, range: range === "12m" ? undefined : range, freight: withFreight ? "1" : undefined, ...over };
    for (const [k, v] of Object.entries(m)) if (v) q.set(k, v);
    const qs = q.toString();
    return `/suppliers/${id}${qs ? `?${qs}` : ""}`;
  };
  let chart: React.ReactNode = null;
  let foot = "";
  if (inWin.length > 0 && metric === "units") {
    const rows = inWin.map((r) => ({ date: r.date, label: r.o.order_number, qty: units.get(r.o.id) ?? 0 }));
    chart = <BarChart buckets={unitBuckets(rows, s, e)} label="Units purchased over time" currency={cur} plain />;
    foot = `${rows.reduce((n, r) => n + r.qty, 0).toLocaleString("en-US")} units across ${plural(inWin.length, "order")}`;
  } else if (inWin.length > 0) {
    const rows = inWin.map((r) => ({ date: r.date, label: r.o.order_number, value: r.value, open: r.open }));
    const total = (key: "value" | "open") => rows.reduce((n, r) => n + Math.round(r[key] * 100), 0) / 100;
    chart = <>
      <BarChart buckets={valueBuckets(rows, s, e, (n) => exact.format(n))} label="Order values over time" currency={cur} />
      <div className="chartkey small muted"><span><i className="paid" />Paid</span><span><i className="unpaid" />Outstanding balance</span></div>
    </>;
    foot = `${exact.format(total("value"))} across ${plural(inWin.length, "order")}${total("open") > 0 ? ` · ${exact.format(total("open"))} outstanding` : ""}`;
    const nf = inWin.filter((r) => r.o.totals.basis === "unrecorded").length;
    if (withFreight && nf) foot += `. ${nf} order${nf === 1 ? " has" : "s have"} no freight recorded, so ${nf === 1 ? "it adds" : "they add"} no freight.`;
  }
  const note = `Canceled orders are left out.${metric === "values" ? ` Each order's full value${withFreight ? ", with express and ocean freight," : ""} counts when it went into production; a pending order counts on its first payment, or its order date if nothing is paid.` : ""}${history.total > history.orders.length ? ` Only the newest ${history.orders.length} orders are charted.` : ""}`;

  const digits = (supplier.whatsapp ?? "").replace(/\D/g, "");
  const lastOrder = history.orders.map((o) => o.order_date).sort().pop() ?? null;
  const ago = lastOrder ? daysBetween(lastOrder, today) : null;

  const model: PaneModel = {
    kind: "supplier",
    title: supplier.name,
    // eslint-disable-next-line @next/next/no-img-element
    image: photoUrl ? <img src={photoUrl} alt={`Contact photo for ${supplier.name}`} /> : <Avatar name={supplier.name} />,
    chip: supplier.archived_at ? <Chip>Archived</Chip> : undefined,
    meta: <>{supplier.contact_name ?? "No contact yet"} · {ago === null ? "no orders yet" : ago <= 0 ? "last order today" : ago === 1 ? "last order yesterday" : `last order ${ago} days ago`}</>,
    stats: [
      { label: "Total spend", value: spent === null ? "—" : money(spent, cur) },
      { label: "Orders", value: history.total.toLocaleString("en-US") },
      { label: "Avg. cycle", value: averageCycleLabel(avgCycle) },
      { label: "Avg. shipping", value: averageCycleLabel(avgShip) },
      { label: "Products", value: book.length.toLocaleString("en-US") },
    ],
    actions: <>
      {!supplier.archived_at && <Link className="btn primary" href={`/orders/new?supplier=${id}`}><ButtonIcon name="neworder" />New order</Link>}
      {digits.length >= 7 && <WhatsAppLink className="btn" href={`https://wa.me/${digits}`} digits={digits}>WhatsApp</WhatsAppLink>}
      {supplier.email && <a className="btn" href={`mailto:${supplier.email}`}>Email</a>}
      <MoreMenu label="More actions">
        <Link className="mitem" href={`/suppliers/${id}/edit`}><ButtonIcon name="edit" />Edit supplier</Link>
        <ActionForm name="suppliers.setSupplierArchived" success="Saved">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="archive" value={supplier.archived_at ? "0" : "1"} />
          <button type="submit"><ButtonIcon name={supplier.archived_at ? "restore" : "archive"} />{supplier.archived_at ? "Restore supplier" : "Archive supplier"}</button>
        </ActionForm>
      </MoreMenu>
    </>,
  };
  const noteExtras = await loadNoteExtras(supabase, ws, "suppliers", supplier.id, supplier.notes);
  const TABS = [["details", "Details"], ["orders", "Orders"], ["prices", "Price book"], ["trends", "Trends"], ["notes", "Notes"]].map(([t, label]) => ({ id: t, anchor: t === "trends" ? "trends" : `sec-${t}`, label, flag: t === "notes" && noteExtras.important }));
  const detail = (field: string, label: string, value: string | number | null, input: React.ReactNode, shown?: React.ReactNode) => (
    <div><InlineEdit label={label} action="suppliers.setDetail" success={`${label} saved`} hidden={{ id, field }} field={input}>{shown ?? value}</InlineEdit></div>
  );
  const textField = (name: string, label: string, value: string | null, type = "text") => <input name={name} type={type} defaultValue={value ?? ""} aria-label={label} />;

  return (
    <div className="ppage">
      <PaneCrumbs root={<Link className="linkbtn" href="/suppliers">Suppliers</Link>} crumbs={[supplier.name]} />
      <PaneHero model={model} heading="h1" />
      {error && <p className="alert" role="alert">{error}</p>}
      <PaneStats stats={model.stats ?? []} />
      <SectionTabs kind="supplier" tabs={TABS} />
      <div className="sp-body">
        <PageSection kind="supplier" id="details" anchor="sec-details" heading="Details" summary={supplier.contact_name ?? "Contact and production"}>
          <dl className="factgrid ie-kv">
            {detail("contact_name", "Contact", supplier.contact_name, textField("contact_name", "Contact", supplier.contact_name))}
            {detail("email", "Email", supplier.email, textField("email", "Email", supplier.email, "email"), supplier.email ? <a href={`mailto:${supplier.email}`}>{supplier.email}</a> : null)}
            {detail("phone", "Phone", supplier.phone, textField("phone", "Phone", supplier.phone), supplier.phone ? <a href={`tel:${supplier.phone.replace(/[^\d+]/g, "")}`}>{supplier.phone}</a> : null)}
            {detail("whatsapp", "WhatsApp", supplier.whatsapp, textField("whatsapp", "WhatsApp", supplier.whatsapp))}
            {detail("default_production_days", "Default production days", supplier.default_production_days, <input name="default_production_days" inputMode="numeric" defaultValue={supplier.default_production_days ?? ""} aria-label="Default production days" />)}
            <div><InlineEdit label="Shipping time" action="suppliers.setShipping" success="Shipping time saved" hidden={{ id }} field={<ShippingTimeFields days={shipping.default_ship_days} useActual={shipping.use_actual_shipping} />}>
              {transit ? <>{plural(transit.days, "day")}<span className="muted small" style={{ display: "block" }}>{transit.basis === "actual" ? `Average of ${plural(transit.orders, "delivered order")}` : shipping.use_actual_shipping ? "Default, until there is delivery data" : "Default"}</span>{transit.days === 0 && <span className="muted small" style={{ display: "block" }}>{ZERO_SHIP_NOTE}</span>}</> : <span className="muted">Not set, so no estimated arrival</span>}
            </InlineEdit></div>
            {detail("address", "Address", supplier.address, <textarea name="address" rows={3} defaultValue={supplier.address ?? ""} aria-label="Address" />, supplier.address ? <span className="notetext">{supplier.address}</span> : null)}
          </dl>
        </PageSection>

        <PageSection kind="supplier" id="orders" anchor="sec-orders" heading="Orders" summary={plural(history.total, "order")}>
          <FoldList label="Orders" head={["Order", "Total"]} fit={{ cols: [PAID, BAL] }} rows={orderRows} preview={ORDERS_SHOWN} noun="orders"
            placeholder="Search order number, status or date" empty="No orders with this supplier yet." />
          {history.total > history.orders.length && <p className="muted small">Showing the newest {history.orders.length} of {history.total} orders.</p>}
        </PageSection>

        <PageSection kind="supplier" id="prices" anchor="sec-prices" heading="Price book" summary={plural(book.length, "product")}
          aside={supplier.archived_at ? undefined : <OpenDialogButton dialog="price-add">Add price</OpenDialogButton>}>
          <div className="pricebook">
            <FoldList label="Price book" head={["Product", "Unit cost"]} fit={{ cols: [MSRP, MARGIN, LAST], action: true, plain: true, menus: true }} rows={priceRows} sorts={SORTS} noun="products"
              placeholder="Search name, SKU or barcode" empty="No products priced by this supplier yet." />
          </div>
        </PageSection>

        <PageSection kind="supplier" id="trends" anchor="trends" heading="Purchase trends" summary={foot || undefined} aside={
          <div className="seg" role="group" aria-label="Chart">
            <Link href={href({ chart: undefined, freight: undefined })} replace scroll={false} className={metric === "units" ? "on" : undefined}>Units purchased</Link>
            <Link href={href({ chart: "values" })} replace scroll={false} className={metric === "values" ? "on" : undefined}>Order values</Link>
          </div>
        }>
          <TrendsChart range={range} rangeHref={(k) => href({ range: k === "12m" ? undefined : k })}
            freight={metric === "values" ? { on: withFreight, without: href({ freight: undefined }), with: href({ freight: "1" }) } : undefined}
            chart={chart} foot={foot} empty={`No orders with this supplier ${range === "all" ? "yet" : "in this period"}.`} note={note} />
        </PageSection>

        <NotesSection kind="supplier" notes={supplier.notes} {...noteExtras} action="suppliers.setDetail" hidden={{ id, field: "notes" }} />
      </div>

      <FormDialog id="price-add" heading="Add to price book">
        <ActionForm name="catalogue.addPriceBookEntry" success="Price added" reset guard className="stack">
          <input type="hidden" name="from_supplier" value={id} />
          <PriceBookPicker supplierId={id} />
        </ActionForm>
      </FormDialog>
    </div>
  );
}

export default timedPage("supplier", SupplierPage);
