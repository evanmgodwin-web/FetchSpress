import { ButtonIcon } from "@/components/ButtonIcon";
import { fmtCost } from "@/lib/costInput";
import { DatePicker } from "@/components/DatePicker";
import { InlineEdit } from "@/components/InlineEdit";
import Link from "next/link";
import { chunk } from "@/lib/paging";
import { Avatar } from "@/components/Avatar";
import { OrderLinesEditor } from "@/components/OrderLinesEditor";
import { productImageUrls } from "@/lib/thumbs";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/workspace";
import { Chip } from "@/components/Chip";
import { orderHeader } from "@/components/orderHeader";
import { PaneCrumbs, PaneHero, PaneStats, type PaneModel } from "@/components/SidePane";
import { PageSection } from "@/components/PageSection";
import { SectionTabs } from "@/components/SectionTabs";
import { MoreMenu } from "@/components/MoreMenu";
import { QvList, QvRow, type RowCol } from "@/components/QvList";
import { FormDialog, OpenDialogButton, OpenDialogItem } from "@/components/FormDialog";
import { EditLinesButton, EditableLines } from "@/components/EditableLines";
import { STATUSES, STATUS_LABEL, UUID_RE, fmtDate, money, type OrderStatus } from "@/lib/format";
import { orderRevenue, orderTotals, stillOwed, subtotalCents } from "@/lib/totals";
import { randomUUID } from "node:crypto";

import { DocumentUpload } from "@/components/DocumentUpload";
import { ActionForm } from "@/components/ActionForm";
import { OrderStatusSelect } from "@/components/OrderStatusSelect";
import { ZERO_SHIP_NOTE } from "@/lib/shipping";
import { ShiftMark } from "@/components/ShiftMark";
import { RemoveDocumentButton } from "@/components/RemoveDocumentButton";
import { documentTypeLabel, fileSizeLabel } from "@/lib/files";
import { addOrderDocument } from "../document-actions";
import { NotesSection } from "@/components/NotesSection";
import { loadNoteExtras } from "@/lib/noteData";
import { addEstimateDates, loadCycleHistory, loadShippingSettings } from "@/lib/orderData";
import { arrivalShift, balanceDueOn, orderPace, transitTimes, typicalCycles } from "@/lib/orderBoard";
import { cycleDays, cycleLabel, productionDays, readyInfo, readyText, todayIn } from "@/lib/forecast";
import { timedPage } from "@/lib/timingPage";
import { ArrowUpRight, Button } from "@/components/Button";
import { PaymentFields } from "@/components/PaymentFields";
import { RecordPaymentForm } from "./RecordPaymentForm";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string; tracking_url: string | null;
  supplier_invoice_number: string | null; production_days: number; production_ends_on: string | null; delivered_on: string | null; cycle_started_on: string | null; started_set_on: string | null; ready_set_on: string | null; arrival_set_on: string | null; production_done_on: string | null; cycle_time_days: number | null;
};
type LineRow = { id: string; product_id: string; product_name_snapshot: string; sku_snapshot: string; quantity: number; unit_cost: number | string };
type PaymentRow = { id: string; type: string; amount: number | string; payment_date: string; voided_at: string | null; void_reason: string | null; confirmation_number: string | null };
type FreightRow = { id: string; method: string | null; amount: number | string };
type DocRow = { id: string; storage_path: string; original_name: string; size_bytes: number; created_at: string; document_type: string | null };
type AuditRow = { id: string; action: string; occurred_at: string; previous_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null };
const AUDIT_LABEL: Record<string, string> = {
  production_days_change: "Production days changed", order_date_change: "Order date changed", delivery_date_change: "Delivery date changed", cycle_dates_change: "Order dates changed", freight_charge_added: "Freight charge added", freight_charge_removed: "Freight charge removed",
  order_line_changed: "Line changed", freight_adjustment: "Freight adjusted", payment_void: "Payment voided", order_line_added: "Line added", order_line_removed: "Line removed",
};
const PAY_TYPE: Record<string, string> = { deposit: "Deposit", balance: "Balance", shipping: "Shipping/Freight" };

async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;

  const orderRes = await supabase.from("orders").select("id, order_number, order_date, status, supplier_id, tracking_url, supplier_invoice_number, production_days, production_ends_on, delivered_on, cycle_started_on, production_done_on, cycle_time_days, started_set_on, ready_set_on, arrival_set_on").eq("workspace_id", ws).eq("id", id).maybeSingle();
  if (orderRes.error) throw new Error(orderRes.error.message);
  const order = orderRes.data as OrderRow | null;
  if (!order) notFound();

  const [supplierRes, linesRes, paymentsRes, freightRes, receiptRes] = await Promise.all([
    supabase.from("suppliers").select("name").eq("workspace_id", ws).eq("id", order.supplier_id).maybeSingle(),
    supabase.from("order_lines").select("id, product_id, product_name_snapshot, sku_snapshot, quantity, unit_cost").eq("workspace_id", ws).eq("order_id", id).order("product_name_snapshot"),
    supabase.from("payments").select("id, type, amount, payment_date, voided_at, void_reason, confirmation_number").eq("workspace_id", ws).eq("order_id", id).order("payment_date"),
    supabase.from("order_freight_charges").select("id, method, amount").eq("workspace_id", ws).eq("order_id", id),
    // From the inventory migration; if it is not applied yet this simply returns an error and no receipt is shown.
    supabase.from("inventory_receipts").select("id, receipt_number").eq("workspace_id", ws).eq("order_id", id).maybeSingle(),
  ]);
  const lines = (linesRes.data ?? []) as LineRow[];
  const payments = (paymentsRes.data ?? []) as PaymentRow[];
  const freight = (freightRes.data ?? []) as FreightRow[];
  const receipt = receiptRes.error ? null : (receiptRes.data as { id: string; receipt_number: string } | null);
  const supplierName = (supplierRes.data as { name: string } | null)?.name ?? "—";
  const onOrder = new Set(lines.map((l) => l.product_id));
  // Pictures only for the products on this order (decision 113).
  const lineProducts = lines.length ? (((await supabase.from("products").select("id, primary_image_file_id, msrp").eq("workspace_id", ws).in("id", [...onOrder])).data ?? []) as { id: string; primary_image_file_id: string | null; msrp: number | string | null }[]) : [];
  const images = await productImageUrls(supabase, ws, lineProducts);
  // The supplier's own priced products are loaded up front for the add-a-product picker (decision 117); the rest of the catalogue is searched on demand.
  const linkedRes = await supabase.from("supplier_products").select("product_id, current_unit_cost").eq("workspace_id", ws).eq("supplier_id", order.supplier_id).is("archived_at", null).limit(1000);
  const linkedCost = new Map(((linkedRes.data ?? []) as { product_id: string; current_unit_cost: number | string }[]).filter((x) => !onOrder.has(x.product_id)).map((x): [string, number] => [x.product_id, Number(x.current_unit_cost)]));
  const linkedProducts = (await Promise.all(chunk([...linkedCost.keys()], 100).map((ids) => supabase.from("products").select("id, name, sku, gtin").eq("workspace_id", ws).is("archived_at", null).in("id", ids)))).flatMap((r) => (r.data ?? []) as { id: string; name: string; sku: string; gtin: string | null }[]);
  // The supplier's current catalogue price for each product already on this order, to ask whether a changed cost should update it
  const onOrderPrices = onOrder.size === 0 ? [] : ((await supabase.from("supplier_products").select("product_id, current_unit_cost").eq("workspace_id", ws).eq("supplier_id", order.supplier_id).is("archived_at", null).in("product_id", [...onOrder])).data ?? []) as { product_id: string; current_unit_cost: number | string }[];
  const catalogue = Object.fromEntries(onOrderPrices.map((x) => [x.product_id, Number(x.current_unit_cost)]));
  const linked = linkedProducts.map((p) => ({ id: p.id, name: p.name, sku: p.sku, gtin: p.gtin, linked: true, cost: linkedCost.get(p.id) ?? null })).sort((a, b) => a.name.localeCompare(b.name));
  // Documents (migration 20261212000200); if it is not applied yet this returns an error and no documents are shown.
  const docsRes = await supabase.from("files").select("id, storage_path, original_name, size_bytes, created_at, document_type")
    .eq("workspace_id", ws).eq("order_id", id).eq("purpose", "order_document").is("removed_at", null).order("created_at", { ascending: false });
  const docs = (docsRes.error ? [] : (docsRes.data ?? [])) as DocRow[];
  const docUrls = new Map<string, string>();
  if (docs.length) {
    const signed = await supabase.storage.from("workspace-files").createSignedUrls(docs.map((d) => d.storage_path), 3600);
    for (const r of signed.data ?? []) if (r.path && r.signedUrl) docUrls.set(r.path, r.signedUrl);
  }
  const recordIds = [order.id, ...lines.map((l) => l.id), ...payments.map((p) => p.id), ...freight.map((f) => f.id)];
  const auditRes = await supabase.from("audit_events").select("id, action, occurred_at, previous_values, new_values").eq("workspace_id", ws).in("record_id", recordIds).order("occurred_at", { ascending: false }).limit(30);
  const history = (auditRes.error ? [] : (auditRes.data ?? [])) as AuditRow[];
  // Read on its own, so the order page still opens if the notes column has not been added to the database yet.
  const notesRes = await supabase.from("orders").select("notes").eq("workspace_id", ws).eq("id", order.id).maybeSingle();
  const notes = (notesRes.data as { notes: string | null } | null)?.notes ?? null;
  const noteExtras = await loadNoteExtras(supabase, ws, "orders", order.id, notes);
  const today = todayIn(workspace.timezone);
  const ready = readyInfo(order.status, order.production_ends_on, today, order.production_done_on);
  const cycle = cycleDays({ order_date: order.order_date, cycle_started_on: order.cycle_started_on, production_done_on: order.production_done_on, delivered_on: order.delivered_on, status: order.status }, today);
  const dates = { order_date: order.order_date, cycle_started_on: order.cycle_started_on, production_done_on: order.production_done_on, delivered_on: order.delivered_on, status: order.status };
  const made = productionDays(dates, today);
  const delivered = await loadCycleHistory(supabase, ws);
  const typical = typicalCycles(delivered);
  const transit = transitTimes(await loadShippingSettings(supabase, ws), delivered).get(order.supplier_id) ?? null;
  await addEstimateDates(supabase, ws, [order]);
  const pace = orderPace(order, today, typical.bySupplier.get(order.supplier_id) ?? null, transit);
  const arrival = pace.arrival;
  const moved = arrivalShift(pace, order.production_ends_on, fmtDate);
  const started = !["pending", "canceled"].includes(order.status);
  /** A date the user can correct; clearing it goes back to the worked-out one (decision 287). */
  const cycleDate = (label: string, kind: "started" | "ready" | "arrival", value: string | null, entered: string | null) => (
    <div><InlineEdit label={label} action="orders.setCycleDate" success={`${label} saved`} hidden={{ order_id: order.id, kind, was: value ?? "" }} canEdit={started}
      field={<DatePicker name="date" defaultValue={value ?? ""} today={today} min={kind === "started" ? order.order_date : kind === "arrival" ? order.production_done_on ?? order.started_set_on ?? order.order_date : order.started_set_on ?? order.order_date} max={kind === "arrival" ? undefined : today} clearable />}>{value ? <>{fmtDate(value)}{entered && <span className="muted small" style={{ display: "block" }}>Entered by you</span>}{kind === "arrival" && moved && <span style={{ display: "block" }}><ShiftMark shift={moved} /></span>}{kind === "arrival" && !entered && transit?.days === 0 && <span className="muted small" style={{ display: "block" }}>{ZERO_SHIP_NOTE}</span>}</> : null}</InlineEdit></div>
  );
  const locked = payments.some((p) => !p.voided_at);

  const totals = orderTotals(lines, freight, payments);
  const cur0 = cur;
  // Projected revenue uses each product's current catalogue MSRP (decision 165).
  const msrpOf = new Map(lineProducts.map((p) => [p.id, p.msrp]));
  const rev = orderRevenue(lines.map((l) => ({ quantity: l.quantity, unit_cost: l.unit_cost, msrp: msrpOf.get(l.product_id) ?? null })), totals.charge, totals.basis);
  const netTip = `${money(rev.revenue, cur0)} revenue at MSRP\n− ${money(rev.cost, cur0)} product cost\n− ${money(rev.shipping, cur0)} shipping${rev.shippingKnown ? "" : " (not recorded yet)"}`;
  const paidPct = totals.grand > 0 ? Math.max(0, Math.min(100, Math.round((totals.paid / totals.grand) * 100))) : 0;
  const editable = ["pending", "in_production", "shipped"].includes(order.status);
  const dueLeft = projectedLeft(lines, payments);
  const methodLabel = (m: string | null) => (m === "express" ? "Express" : m === "ocean_freight" ? "Ocean freight" : "Freight");
  const chargeMethods = [...new Set(freight.map((f) => f.method))];
  const basisTxt = { entered: chargeMethods.map((m) => (m ? methodLabel(m) : "Method not specified")).join(", "), inferred: "Inferred from shipping payments", unrecorded: "Not recorded" }[totals.basis];
  const owed = stillOwed(lines, freight, payments);
  const productBlocked = owed.product > 0 ? "" : "products paid";
  const payBlocked = { deposit: productBlocked, balance: productBlocked, shipping: freight.length === 0 ? "add a freight charge first" : owed.freight > 0 ? "" : "freight paid" };
  const canPay = owed.product > 0 || owed.freight > 0;

  const head = orderHeader({
    number: order.order_number, status: order.status, currency: cur0, total: totals.grand, balance: totals.net,
    freightRecorded: totals.basis !== "unrecorded", estimatedOn: arrival, deliveredOn: order.delivered_on, lineCount: lines.length,
  });
  const canceled = order.status === "canceled";
  const toReceive = order.status === "delivered" && !receipt;
  const owes = !canceled && totals.net > 0;
  const model: PaneModel = {
    ...head,
    meta: <><Link href={`/suppliers/${order.supplier_id}`}>{supplierName}</Link> · ordered {fmtDate(order.order_date)}</>,
    stats: [...head.stats,
      { label: "Production time", value: <span style={{ fontSize: 17 }}>{cycleLabel(made)}</span> },
      { label: "Cycle time", value: <span style={{ fontSize: 17 }}>{cycleLabel(cycle)}</span> }],
    actions: <>
      {toReceive ? <Link className="btn primary" href={`/orders/${order.id}/receive`}><ButtonIcon name="receive" />Receive Inventory</Link>
        : owes && canPay ? <OpenDialogButton dialog="pay" variant="primary">Record payment</OpenDialogButton> : null}
      {receipt && <Link className="btn" href={`/inventory/receipts/${receipt.id}`}><ButtonIcon name="receipt" />View receipt</Link>}
      {order.tracking_url
        ? <Button href={order.tracking_url} external icon={<ArrowUpRight />}>Track</Button>
        : <Button href="#" disabled icon={<ArrowUpRight />} tip="Add a tracking URL under Details">Track</Button>}
      <OrderStatusSelect orderId={order.id} status={order.status} options={STATUSES.map((st) => ({ value: st, label: STATUS_LABEL[st] }))} />
      {receipt && <Chip tone="good">Inventory received</Chip>}
    </>,
  };
  const TABS = [["details", "Details"], ["products", "Products"], ["freight", "Freight"], ["payments", "Payments"], ["revenue", "Revenue"], ["files", "Files"], ["history", "History"], ["notes", "Notes"]].map(([t, label]) => ({ id: t, anchor: `sec-${t}`, label, flag: t === "notes" && noteExtras.important }));
  const QTY: RowCol = { head: "Qty", w: 80 };
  const UNIT: RowCol = { head: "Unit cost", w: 100 };
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const activePays = payments.filter((p) => !p.voided_at).length;
  const methodField = (value: string) => (
    <label className="field"><span>Method</span><select name="freight_method" defaultValue={value}><option value="">Not specified</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select></label>
  );
  const productList = lines.length === 0 ? <p className="sp-none">This order has no products yet.</p> : (
    <QvList label="Products" head={["Product", "Line total"]} fit={{ cols: [QTY, UNIT], plain: true }}>
      {lines.map((l) => (
        <QvRow key={l.id} fit id={l.id} label={l.product_name_snapshot} href={`/catalogue/${l.product_id}`} name={l.product_name_snapshot}
          leading={images.get(l.product_id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(l.product_id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={l.product_name_snapshot} />}
          sub={`${l.quantity.toLocaleString("en-US")} × ${money(l.unit_cost, cur0)}`} fullSub={<span className="mono">{l.sku_snapshot}</span>}
          cols={[QTY, UNIT]} cells={[{ v: l.quantity.toLocaleString("en-US"), num: true }, { v: money(l.unit_cost, cur0), num: true }]}
          figure={money(subtotalCents([l]) / 100, cur0)} />
      ))}
    </QvList>
  );

  return (
    <div className="ppage noimg">
      <PaneCrumbs root={<Link className="linkbtn" href="/orders">Orders</Link>} crumbs={[supplierName]} code={order.order_number} />
      <PaneHero model={model} heading="h1" />
      {error && <p className="alert" role="alert">{error}</p>}
      <PaneStats stats={model.stats ?? []} />
      <SectionTabs kind="order" tabs={TABS} />
      <div className="sp-body">
        <PageSection kind="order" id="details" anchor="sec-details" heading="Details" summary={ready?.state === "overdue" || ready?.state === "soon" || ready?.state === "ready" ? readyText(ready) : "Dates, invoice, tracking"}>
          <dl className="factgrid ie-kv">
            <div><InlineEdit label="Order date" action="orders.setOrderDate" success="Order date saved" hidden={{ order_id: order.id }} field={<DatePicker name="order_date" defaultValue={order.order_date} today={today} max={started ? today : undefined} />}>{fmtDate(order.order_date)}</InlineEdit></div>
            {cycleDate("Production started", "started", started ? order.cycle_started_on : null, order.started_set_on)}
            <div><InlineEdit label="Production days" action="orders.setProductionDays" success="Production days saved" hidden={{ order_id: order.id }} canEdit={editable} field={<input name="production_days" inputMode="numeric" defaultValue={order.production_days} aria-label="Production days" />}>{order.production_days}</InlineEdit></div>
            <div>
              <dt>Estimated ship date</dt>
              <dd>{order.status === "pending" ? <span className="muted">Set when the order leaves Pending</span> : fmtDate(order.production_ends_on)}
                {ready && (ready.state === "ready" || !order.production_done_on) && <div>{ready.state === "ready" ? <Chip tone="info">Ready to ship</Chip> : ready.state === "overdue" ? <Chip tone="bad">{readyText(ready)}</Chip> : ready.state === "soon" ? <Chip tone="warn">{readyText(ready)}</Chip> : ready.state === "ok" ? <Chip tone="info">{ready.left} business days left</Chip> : null}</div>}
              </dd>
            </div>
            {cycleDate("Ready to ship", "ready", started ? order.production_done_on : null, order.ready_set_on)}
            {cycleDate("Estimated arrival", "arrival", started ? (arrival ?? order.arrival_set_on) : null, pace.replaced ? null : order.arrival_set_on)}
            {order.status === "delivered" && order.delivered_on && <div><InlineEdit label="Delivered on" action="orders.setDeliveredDate" success="Delivery date saved" hidden={{ order_id: order.id }} field={<DatePicker name="delivered_on" defaultValue={order.delivered_on} today={today} min={order.production_done_on ?? order.started_set_on ?? order.order_date} />}>{fmtDate(order.delivered_on)}</InlineEdit></div>}
            <div>
              <dt>Balance due</dt><dd>{order.status === "canceled" ? "Canceled" : dueLeft > 0 ? (order.status === "pending" ? <><b>{money(dueLeft, cur0)}</b> <span className="muted">(date set when the order leaves Pending)</span></> : <><b>{money(dueLeft, cur0)}</b> on {fmtDate(balanceDueOn(order, today))}</>) : "No product balance outstanding"}</dd>
            </div>
            <div><InlineEdit label="Supplier invoice number" action="orders.saveInvoice" success="Invoice number saved" hidden={{ order_id: order.id }} field={<input name="invoice" defaultValue={order.supplier_invoice_number ?? ""} aria-label="Supplier invoice number" />}>{order.supplier_invoice_number}</InlineEdit></div>
            <div><InlineEdit label="Tracking URL" action="orders.setTracking" success="Tracking link saved" hidden={{ order_id: order.id }} field={<input name="tracking_url" type="url" defaultValue={order.tracking_url ?? ""} placeholder="https://www.carrier.com/track?id=123" aria-label="Tracking URL" />}>{order.tracking_url ? <a href={order.tracking_url} target="_blank" rel="noopener noreferrer">{order.tracking_url}</a> : null}</InlineEdit></div>
          </dl>
          <p className="muted small" style={{ margin: "10px 0 0" }}>Production time runs from the deposit (or the day the order went into production) until the order is ready to ship: the date you entered, otherwise the day it was marked Shipped. Cycle time runs from the same start to delivery. Estimated ship dates skip weekends (not holidays); shipping time and lateness count calendar days. The balance due is the product subtotal minus deposits and balance payments, so freight is excluded.</p>
        </PageSection>

        <PageSection kind="order" id="products" anchor="sec-products" heading="Products" summary={plural(lines.length, "product")}
          aside={locked ? <><Chip tone="muted">Locked: active payment exists</Chip> <Button disabled tip="Locked: an active payment exists">Edit products</Button></> : <EditLinesButton />}>
          {locked ? productList : (
            <EditableLines list={productList} editor={
              <OrderLinesEditor
                key={lines.map((l) => `${l.id}:${l.quantity}:${l.unit_cost}`).join("|")}
                orderId={order.id} supplierId={order.supplier_id} supplierName={supplierName} currency={cur0} linked={linked} catalogue={catalogue}
                lines={lines.map((l) => ({ id: l.id, productId: l.product_id, name: l.product_name_snapshot, sku: l.sku_snapshot, qty: String(l.quantity), cost: fmtCost(Number(l.unit_cost)), image: images.get(l.product_id) ?? null }))}
              />
            } />
          )}
        </PageSection>

        <PageSection kind="order" id="freight" anchor="sec-freight" heading="Freight" summary={freight.length ? plural(freight.length, "charge") : "None"} aside={<OpenDialogButton dialog="freight-add">Add freight</OpenDialogButton>}>
          {freight.length === 0 ? <p className="sp-none">No freight charges entered.</p> : (
            <QvList label="Freight charges" head={["Charge", "Amount"]} fit={{ action: true, plain: true, menus: true }}>
              {freight.map((f) => (
                <QvRow key={f.id} fit id={f.id} label={methodLabel(f.method)} leading={<Avatar name={methodLabel(f.method)} />} name={methodLabel(f.method)} sub="Freight charge" figure={money(f.amount, cur0)}
                  action={<>
                    <MoreMenu label={`More actions for the ${methodLabel(f.method)} charge`} closeOnPick>
                      <OpenDialogItem dialog={`freight-${f.id}`}><ButtonIcon name="edit" />Edit</OpenDialogItem>
                      <ActionForm name="orders.removeCharge" success="Freight removed">
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="charge_id" value={f.id} />
                        <button type="submit" className="danger"><ButtonIcon name="delete" />Remove</button>
                      </ActionForm>
                    </MoreMenu>
                    <FormDialog id={`freight-${f.id}`} heading="Edit freight charge">
                      <ActionForm name="orders.saveCharge" success="Freight saved" guard className="stack">
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="charge_id" value={f.id} />
                        {methodField(f.method ?? "")}
                        <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" defaultValue={Number(f.amount).toFixed(2)} /></label>
                        <button type="submit" className="primary">Save</button>
                      </ActionForm>
                    </FormDialog>
                  </>} />
              ))}
            </QvList>
          )}
          {totals.basis === "unrecorded" && !canceled && <div className="note">Freight is unrecorded. Add a freight charge, record a shipping payment, or add a $0 charge.</div>}
          {totals.discrepancy > 0 && <div className="note">Shipping payments exceed the entered freight charges by {money(totals.discrepancy, cur0)}. Add the missing charge with Add freight.</div>}
        </PageSection>

        <PageSection kind="order" id="payments" anchor="sec-payments" heading="Payments" summary={totals.net <= 0 && totals.grand > 0 ? "Paid in full" : plural(activePays, "payment")} aside={<OpenDialogButton dialog="pay" disabled={!canPay} tip={canPay ? undefined : "Nothing is owed. Add a freight charge to record a freight payment."}>Record payment</OpenDialogButton>}>
          <div className="meterlabel"><span>{totals.grand > 0 && totals.net <= 0 ? <span className="pass">Paid in full ✓</span> : `Paid ${money(totals.paid, cur0)}`}</span><span>{paidPct}% of {money(totals.grand, cur0)}</span></div>
            <div className="meter"><i style={{ width: `${paidPct}%` }} /></div>
            <dl className="sum">
              <dt>Product subtotal</dt><dd>{money(totals.sub, cur0)}</dd>
              <dt>Shipping charge<div className="small">{basisTxt}</div></dt><dd>{money(totals.charge, cur0)}</dd>
              <div className="rule" />
              <dt>Grand total</dt><dd className="big">{money(totals.grand, cur0)}</dd>
              <dt>Paid to date</dt><dd>{money(totals.paid, cur0)}</dd>
              <div className="rule" />
              <dt>{totals.net < 0 ? "Credit" : "Remaining balance"}</dt><dd className={`big${totals.net < 0 ? " pass" : ""}`}>{order.status === "canceled" ? "—" : money(Math.abs(totals.net), cur0)}</dd>
            </dl>
          {canceled && <div className="note">Canceled. The order and its payment history are kept.</div>}
          {payments.length === 0 ? <p className="sp-none">No payments recorded yet.</p> : (
            <QvList label="Payments" head={["Payment", "Amount"]} fit={{ action: true, menus: true }}>
              {payments.map((p) => {
                const name = PAY_TYPE[p.type] ?? p.type;
                const line = [fmtDate(p.payment_date), p.confirmation_number ? `conf. ${p.confirmation_number}` : null, p.voided_at ? `voided: ${p.void_reason ?? ""}` : null].filter(Boolean).join(" · ");
                return (
                  <QvRow key={p.id} fit id={p.id} label={name} leading={<Avatar name={name} />} name={name} sub={line} archived={!!p.voided_at}
                    figure={money(p.amount, cur0)} chip={p.voided_at ? <Chip tone="muted">Voided</Chip> : <Chip tone="good">Paid</Chip>}
                    action={p.voided_at ? null : <>
                      <MoreMenu label={`More actions for the ${name} payment`} closeOnPick>
                        <OpenDialogItem dialog={`void-${p.id}`} danger><ButtonIcon name="delete" />Void payment</OpenDialogItem>
                      </MoreMenu>
                      <FormDialog id={`void-${p.id}`} heading={`Void the ${money(p.amount, cur0)} ${name.toLowerCase()} payment`}>
                        <ActionForm name="orders.voidPayment" success="Payment voided" className="stack">
                          <input type="hidden" name="order_id" value={order.id} />
                          <input type="hidden" name="payment_id" value={p.id} />
                          <label className="field"><span>Reason to void</span><input name="reason" required /></label>
                          <button type="submit" className="danger">Void payment</button>
                        </ActionForm>
                      </FormDialog>
                    </>} />
                );
              })}
            </QvList>
          )}
        </PageSection>

        <PageSection kind="order" id="revenue" anchor="sec-revenue" heading="Projected revenue" summary={canceled || rev.priced === 0 ? undefined : `${money(rev.net, cur0)} net`}>
          <dl className="factgrid">
            <div><dt>Revenue at MSRP</dt><dd>{canceled ? "—" : money(rev.revenue, cur0)}</dd></div>
            <div><dt>Projected net revenue</dt><dd className={rev.net < 0 && !canceled ? "neg" : undefined}>{canceled || rev.priced === 0 ? "—" : <span className="nettip" tabIndex={0} data-tip={netTip}>{money(rev.net, cur0)}</span>}</dd></div>
            <div><dt>{rev.shippingKnown ? "Share of revenue" : "Share of revenue, before shipping"}</dt><dd>{rev.marginPct === null || canceled ? "—" : `${rev.marginPct.toFixed(1)}%`}</dd></div>
          </dl>
          {order.status !== "canceled" && rev.missing > 0 && <div className="note">{rev.missing} of {lines.length} product{lines.length === 1 ? " has" : "s have"} no MSRP, so {rev.missing === 1 ? "it is" : "they are"} left out of revenue and cost. Set the MSRP on the product to include {rev.missing === 1 ? "it" : "them"}.</div>}
          <p className="muted small" style={{ margin: "10px 0 0" }}>Quantity × each product&apos;s current MSRP, so it moves if the MSRP changes.</p>
        </PageSection>

        <PageSection kind="order" id="files" anchor="sec-files" heading="Files" summary={plural(docs.length, "file")}>
          {docs.length === 0 ? <p className="muted" style={{ marginTop: 0 }}>No documents yet.</p> : (
            <ul className="doclist">
              {docs.map((d) => (
                <li key={d.id}>
                  <span className="dname">
                      {docUrls.get(d.storage_path) ? <a href={docUrls.get(d.storage_path)} target="_blank" rel="noopener noreferrer">{d.original_name}</a> : d.original_name}
                      <span className="small muted" style={{ display: "block" }}>{documentTypeLabel(d.document_type)} · {fileSizeLabel(Number(d.size_bytes))} · {fmtDate(new Date(d.created_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))}</span>
                    </span>
                  <MoreMenu label={`More actions for ${d.original_name}`}>
                    <RemoveDocumentButton orderId={order.id} fileId={d.id} name={d.original_name} />
                  </MoreMenu>
                </li>
              ))}
            </ul>
          )}
          <DocumentUpload workspaceId={ws} onUploaded={addOrderDocument.bind(null, id)} />
        </PageSection>

        <PageSection kind="order" id="history" anchor="sec-history" heading="History" summary={plural(history.length, "change")}>
          {history.length === 0 ? <p className="sp-none">No audited changes yet. Freight adjustments, order-date and production-day changes and voids appear here.</p> : (
            <ul className="audit">
                {history.map((e) => {
                  const next = e.new_values ?? {};
                  const body = Object.keys(next).map((k) => `${k}: ${e.previous_values && k in e.previous_values ? `${String(e.previous_values[k])} → ` : ""}${String(next[k])}`).join(", ");
                  return (
                    <li key={e.id}>
                      <b>{AUDIT_LABEL[e.action] ?? e.action.replace(/_/g, " ")}</b> <span className="muted small">{new Date(e.occurred_at).toLocaleString("en-US", { timeZone: workspace.timezone, dateStyle: "medium", timeStyle: "short" })}</span>
                      {body && <div className="small">{body}</div>}
                    </li>
                  );
                })}
              </ul>
          )}
        </PageSection>

        <NotesSection kind="order" notes={notes} {...noteExtras} selfId={order.id} canEdit={!notesRes.error} action="orders.saveOrderNotes" hidden={{ order_id: order.id }} />
      </div>

      <RecordPaymentForm dialogId="pay" orderId={order.id} orderNumber={order.order_number} status={order.status} readyEntered={order.ready_set_on}>
        <input type="hidden" name="order_id" value={order.id} />
        <input type="hidden" name="idempotency_key" value={randomUUID()} />
        <PaymentFields today={today} orderDate={order.order_date} readyQuestion={order.ready_set_on ? "" : order.status === "in_production" ? "ask" : order.status === "shipped" || order.status === "delivered" ? "date" : ""} readyMin={order.started_set_on ?? order.order_date} readyMax={order.delivered_on ?? today} blocked={payBlocked} method={chargeMethods.length === 1 ? chargeMethods[0] ?? "" : ""} />
              <div className="row"><button type="submit" className="primary">Record payment</button><span className="muted small">Retrying the same submission never creates a second record.</span></div>
      </RecordPaymentForm>
      <FormDialog id="freight-add" heading="Add a freight charge">
        <ActionForm name="orders.addFreight" success="Freight added" reset guard className="stack">
          <input type="hidden" name="order_id" value={order.id} />
          {methodField("")}
          <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
          <button type="submit" className="primary">Add freight</button>
        </ActionForm>
      </FormDialog>
    </div>
  );
}

/** Product balance still unpaid: product subtotal minus active deposit and balance payments. */
function projectedLeft(lines: LineRow[], payments: PaymentRow[]): number {
  const sub = subtotalCents(lines);
  const paid = payments.filter((p) => !p.voided_at && p.type !== "shipping").reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0);
  return Math.max(0, sub - paid) / 100;
}

export default timedPage("order", OrderPage);
