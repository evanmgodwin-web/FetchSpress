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
import { Chip, StatusChip } from "@/components/Chip";
import { STATUSES, STATUS_LABEL, UUID_RE, fmtDate, money, type OrderStatus } from "@/lib/format";
import { orderRevenue, orderTotals, subtotalCents } from "@/lib/totals";
import { randomUUID } from "node:crypto";

import { DocumentUpload } from "@/components/DocumentUpload";
import { ActionForm } from "@/components/ActionForm";
import { OrderStatusSelect } from "@/components/OrderStatusSelect";
import { RemoveDocumentButton } from "@/components/RemoveDocumentButton";
import { documentTypeLabel, fileSizeLabel } from "@/lib/files";
import { addOrderDocument } from "../document-actions";
import { cycleDays, cycleLabel, readyInfo, readyText, todayIn } from "@/lib/forecast";
import { timedPage } from "@/lib/timingPage";
import { DataTable } from "@/components/DataTable";
import { RecordPaymentForm } from "./RecordPaymentForm";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string; tracking_url: string | null;
  supplier_invoice_number: string | null; production_days: number; production_ends_on: string | null; delivered_on: string | null; cycle_started_on: string | null; cycle_time_days: number | null;
};
type LineRow = { id: string; product_id: string; product_name_snapshot: string; sku_snapshot: string; quantity: number; unit_cost: number | string };
type PaymentRow = { id: string; type: string; amount: number | string; payment_date: string; voided_at: string | null; void_reason: string | null; confirmation_number: string | null };
type FreightRow = { id: string; method: string | null; amount: number | string };
type DocRow = { id: string; storage_path: string; original_name: string; size_bytes: number; created_at: string; document_type: string | null };
type AuditRow = { id: string; action: string; occurred_at: string; previous_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null };
const AUDIT_LABEL: Record<string, string> = {
  production_days_change: "Production days changed", order_date_change: "Order date changed", freight_charge_added: "Freight charge added", freight_charge_removed: "Freight charge removed",
  order_line_changed: "Line changed", freight_adjustment: "Freight adjusted", payment_void: "Payment voided", order_line_added: "Line added", order_line_removed: "Line removed",
};
const PAY_TYPE: Record<string, string> = { deposit: "Deposit", balance: "Balance", shipping: "Shipping" };

async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;

  const orderRes = await supabase.from("orders").select("id, order_number, order_date, status, supplier_id, tracking_url, supplier_invoice_number, production_days, production_ends_on, delivered_on, cycle_started_on, cycle_time_days").eq("workspace_id", ws).eq("id", id).maybeSingle();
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
  const today = todayIn(workspace.timezone);
  const ready = readyInfo(order.status, order.production_ends_on, today);
  const cycle = cycleDays({ order_date: order.order_date, cycle_started_on: order.cycle_started_on, delivered_on: order.delivered_on, status: order.status }, today);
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
  const basisTxt = { entered: `Entered charges (${freight.length})`, inferred: "Inferred from shipping payments", unrecorded: "Not recorded" }[totals.basis];
  const methodLabel = (m: string | null) => (m === "express" ? "Express" : m === "ocean_freight" ? "Ocean freight" : "Freight");

  return (
    <>
      <div className="pagehead">
        <div>
          <div className="row"><h1 className="mono" style={{ fontSize: 20 }}>{order.order_number}</h1><StatusChip status={order.status} /></div>
          <p className="muted">
            {fmtDate(order.order_date)} · <Link href={`/suppliers/${order.supplier_id}`}>{supplierName}</Link>
            {order.supplier_invoice_number ? ` · Invoice ${order.supplier_invoice_number}` : ""}
            {order.delivered_on ? ` · Delivered ${fmtDate(order.delivered_on)} (cycle time ${cycleLabel(cycle)}, frozen)` : cycle !== null ? ` · Cycle time ${cycleLabel(cycle)} so far, counting daily until delivered` : order.status === "pending" ? " · Cycle time starts when the order leaves Pending" : ""}
          </p>
        </div>
        <div className="row">
          {order.status === "delivered" &&
            (receipt ? (
              <>
                <Chip tone="good">Inventory received</Chip>
                <Link className="btn" href={`/inventory/receipts/${receipt.id}`}><ButtonIcon name="receipt" />View receipt</Link>
              </>
            ) : (
              <Link className="btn primary" href={`/orders/${order.id}/receive`}><ButtonIcon name="receive" />Receive Inventory</Link>
            ))}
          <OrderStatusSelect orderId={order.id} status={order.status} options={STATUSES.map((st) => ({ value: st, label: STATUS_LABEL[st] }))} />
          <Link className="btn" href="/orders"><ButtonIcon name="back" />Back to orders</Link>
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}

      <div className="cols flip">
        <div className="stack">
          <section className="card" id="prod-card">
            <header>
              <h3>Production</h3>
              {ready?.state === "overdue" ? <Chip tone="bad">{readyText(ready)}</Chip> : ready?.state === "soon" ? <Chip tone="warn">{readyText(ready)}</Chip> : ready?.state === "ok" ? <Chip tone="info">{ready.left} business days left</Chip> : null}
            </header>
            <dl className="kv ie-kv">
              <InlineEdit label="Order date" action="orders.setOrderDate" success="Order date saved" hidden={{ order_id: order.id }} field={<DatePicker name="order_date" defaultValue={order.order_date} today={today} />}>{fmtDate(order.order_date)}</InlineEdit>
              <InlineEdit label="Production days" action="orders.setProductionDays" success="Production days saved" hidden={{ order_id: order.id }} canEdit={editable} field={<input name="production_days" inputMode="numeric" defaultValue={order.production_days} aria-label="Production days (business days)" style={{ width: 90 }} />}>{order.production_days} business days</InlineEdit>
              <dt>Estimated ready</dt><dd>{order.status === "pending" ? <span className="muted">Set when the order leaves Pending</span> : fmtDate(order.production_ends_on)}</dd>
              <dt>Balance due</dt><dd>{order.status === "canceled" ? "Canceled" : dueLeft > 0 ? (order.status === "pending" ? <><b>{money(dueLeft, cur0)}</b> <span className="muted">(date set when the order leaves Pending)</span></> : <><b>{money(dueLeft, cur0)}</b> on {fmtDate(order.production_ends_on)}</>) : "No product balance outstanding"}</dd>
              <InlineEdit label="Supplier invoice number" action="orders.saveInvoice" success="Invoice number saved" hidden={{ order_id: order.id }} field={<input name="invoice" defaultValue={order.supplier_invoice_number ?? ""} aria-label="Supplier invoice number" style={{ width: 190 }} />}>{order.supplier_invoice_number}</InlineEdit>
            </dl>
            <p className="muted small" style={{ margin: "10px 0 0" }}>Weekends are skipped; holidays are not. The balance is the product subtotal minus deposits and balance payments, so freight is excluded.</p>
          </section>

          <section className="card">
            <header><h3>Balance</h3></header>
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
            {totals.basis === "unrecorded" && order.status !== "canceled" && <div className="note">Freight is unrecorded. Add a freight charge, record a shipping payment, or add a $0 charge.</div>}
            {totals.discrepancy > 0 && <div className="note">Shipping payments exceed the entered freight charges by {money(totals.discrepancy, cur0)}. Add the missing charge below.</div>}
            {order.status === "canceled" && <div className="note">Canceled. The order and its payment history are kept.</div>}
          </section>

          <section className="card">
            <header><h3>Projected revenue</h3></header>
            <dl className="sum">
              <dt>Revenue at MSRP<div className="small">Quantity × each product&apos;s MSRP</div></dt><dd>{order.status === "canceled" ? "—" : money(rev.revenue, cur0)}</dd>
              <div className="rule" />
              <dt>Projected net revenue{rev.marginPct !== null && order.status !== "canceled" && <div className="small">{rev.marginPct.toFixed(1)}% of revenue{rev.shippingKnown ? "" : ", before shipping"}</div>}</dt>
              <dd className={`big${rev.net < 0 && order.status !== "canceled" ? " bad" : ""}`}>{order.status === "canceled" || rev.priced === 0 ? "—" : <span className="nettip" tabIndex={0} data-tip={netTip}>{money(rev.net, cur0)}</span>}</dd>
            </dl>
            {order.status !== "canceled" && rev.missing > 0 && <div className="note">{rev.missing} of {lines.length} product{lines.length === 1 ? " has" : "s have"} no MSRP, so {rev.missing === 1 ? "it is" : "they are"} left out of revenue and cost. Set the MSRP on the product to include {rev.missing === 1 ? "it" : "them"}.</div>}
            <p className="muted small" style={{ margin: "10px 0 0" }}>Uses each product&apos;s current MSRP, so it moves if the MSRP changes.</p>
          </section>

          <section className="card" id="add-freight">
            <header><h3>Freight charges</h3></header>
            {freight.length === 0 ? <p className="muted">No freight charges entered.</p> : (
              <ul className="plain">
                {freight.map((f) => (
                  <li key={f.id}>
                    <ActionForm name="orders.saveCharge" success="Freight saved" guard className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", width: "100%" }}>
                      <input type="hidden" name="order_id" value={order.id} />
                      <input type="hidden" name="charge_id" value={f.id} />
                      <label className="field"><span>Method</span>
                        <select name="freight_method" defaultValue={f.method ?? ""}><option value="">Not specified</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select>
                      </label>
                      <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" defaultValue={Number(f.amount).toFixed(2)} style={{ width: 104 }} /></label>
                      <button type="submit">Save</button>
                      <button type="submit" data-action="orders.removeCharge" data-success="Freight removed" className="danger">Remove</button>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm name="orders.addFreight" success="Freight added" reset guard className="stack" style={{ marginTop: 12 }}>
              <h3>Add a freight charge</h3>
              <input type="hidden" name="order_id" value={order.id} />
              <div className="grid2">
                <label className="field"><span>Method</span><select name="freight_method" defaultValue=""><option value="">Not specified</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select></label>
                <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
              </div>
              <button type="submit">Add freight</button>
            </ActionForm>
          </section>

          <section className="card" id="track-card">
            <header><h3>Tracking</h3>{order.tracking_url ? <a className="trackbtn sm" href={order.tracking_url} target="_blank" rel="noopener noreferrer">Track<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg></a> : <span className="muted small">No tracking URL yet</span>}</header>
            <ActionForm name="orders.setTracking" success="Tracking link saved" className="stack" guard>
              <input type="hidden" name="order_id" value={order.id} />
              <label className="field"><span>Tracking URL</span><input name="tracking_url" type="url" defaultValue={order.tracking_url ?? ""} placeholder="https://www.carrier.com/track?id=123" /></label>
              <div className="row"><button type="submit">Save tracking URL</button></div>
            </ActionForm>
            <p className="muted small" style={{ margin: "10px 0 0" }}>Paste the carrier&apos;s tracking page link. The Track button on the Orders list opens it in a new tab.</p>
          </section>

          <section className="card" id="documents">
            <header><h3>Documents</h3></header>
            {docs.length === 0 ? <p className="muted" style={{ marginTop: 0 }}>No documents yet.</p> : (
              <ul className="doclist">
                {docs.map((d) => (
                  <li key={d.id}>
                    <span className="dname">
                      {docUrls.get(d.storage_path) ? <a href={docUrls.get(d.storage_path)} target="_blank" rel="noopener noreferrer">{d.original_name}</a> : d.original_name}
                      <span className="small muted" style={{ display: "block" }}>{documentTypeLabel(d.document_type)} · {fileSizeLabel(Number(d.size_bytes))} · {fmtDate(new Date(d.created_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))}</span>
                    </span>
                    <RemoveDocumentButton orderId={order.id} fileId={d.id} name={d.original_name} />
                  </li>
                ))}
              </ul>
            )}
            <DocumentUpload workspaceId={ws} onUploaded={addOrderDocument.bind(null, id)} />
          </section>
        </div>

        <div className="stack">
          <section className="card quick">
            <div className="qa">
              <a className="qabtn" href="#record-payment"><span className="qi main"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg></span>Record payment</a>
              <a className="qabtn" href="#add-freight"><span className="qi"><svg viewBox="0 0 24 24"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></svg></span>Add freight</a>
              <a className="qabtn" href="#track-card"><span className="qi"><svg viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.4" /></svg></span>Tracking</a>
            </div>
          </section>

          <section className="card" id="lines">
            <header><h3>Products</h3>{locked ? <Chip tone="muted">Locked: active payment exists</Chip> : <span className="muted small">Editable until the first active payment</span>}</header>
            {locked ? (
              <DataTable>
                  <thead><tr><th aria-label="Picture"></th><th>Product (snapshot)</th><th>SKU</th><th className="num">Qty</th><th className="num">Unit cost</th><th className="num">Line total</th></tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.id}>
                        <td className="thumbcell">{images.get(l.product_id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(l.product_id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={l.product_name_snapshot} />}</td>
                        <td>{l.product_name_snapshot}</td>
                        <td className="mono">{l.sku_snapshot}</td>
                        <td className="num">{l.quantity.toLocaleString("en-US")}</td>
                        <td className="num">{money(l.unit_cost, cur0)}</td>
                        <td className="num">{money(subtotalCents([l]) / 100, cur0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
            ) : (
              <OrderLinesEditor
                key={lines.map((l) => `${l.id}:${l.quantity}:${l.unit_cost}`).join("|")}
                orderId={order.id} supplierId={order.supplier_id} supplierName={supplierName} currency={cur0} linked={linked} catalogue={catalogue}
                lines={lines.map((l) => ({ id: l.id, productId: l.product_id, name: l.product_name_snapshot, sku: l.sku_snapshot, qty: String(l.quantity), cost: fmtCost(Number(l.unit_cost)), image: images.get(l.product_id) ?? null }))}
              />
            )}
          </section>

          <section className="card" id="record-payment">
            <header><h3>Payments</h3></header>
            {payments.length === 0 ? <p className="muted">No payments recorded yet.</p> : (
              <DataTable className="stackable">
                  <thead><tr><th>Date</th><th>Type</th><th className="num">Amount</th><th>Confirmation</th><th></th></tr></thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id} className={p.voided_at ? "void" : undefined}>
                        <td data-l="Date">{fmtDate(p.payment_date)}</td>
                        <td data-l="Type">{PAY_TYPE[p.type] ?? p.type}{p.voided_at ? ` (voided: ${p.void_reason ?? ""})` : ""}</td>
                        <td data-l="Amount" className="num">{money(p.amount, cur0)}</td>
                        <td data-l="Confirmation">{p.confirmation_number ?? "—"}</td>
                        <td data-l="" className="keep">
                          {p.voided_at ? <Chip tone="muted">Voided</Chip> : (
                            <ActionForm name="orders.voidPayment" success="Payment voided" className="row voidrow">
                              <input type="hidden" name="order_id" value={order.id} />
                              <input type="hidden" name="payment_id" value={p.id} />
                              <input name="reason" placeholder="Reason to void" aria-label="Reason for voiding this payment" required />
                              <button type="submit" className="danger">Void</button>
                            </ActionForm>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
            )}
            <hr style={{ margin: "16px 0" }} />
            <RecordPaymentForm orderId={order.id} orderNumber={order.order_number} status={order.status}>
              <h3>Record a payment</h3>
              <input type="hidden" name="order_id" value={order.id} />
              <input type="hidden" name="idempotency_key" value={randomUUID()} />
              <div className="grid3">
                <label className="field"><span>Type</span>
                  <select name="type" defaultValue="deposit"><option value="deposit">Deposit</option><option value="balance">Balance</option><option value="shipping">Shipping</option></select>
                </label>
                <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
                <label className="field"><span>Date</span><DatePicker name="payment_date" defaultValue={today} today={today} /></label>
                <label className="field"><span>Confirmation number</span><input name="confirmation_number" /></label>
                <label className="field"><span>Freight method (shipping only)</span>
                  <select name="freight_method" defaultValue=""><option value="">Not shipping</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select>
                </label>
              </div>
              <div className="row"><button type="submit" className="primary">Record payment</button><span className="muted small">Retrying the same submission never creates a second record.</span></div>
            </RecordPaymentForm>
          </section>

          <section className="card">
            <header><h3>History</h3></header>
            {history.length === 0 ? <p className="muted">No audited changes yet. Freight adjustments, order-date and production-day changes and voids appear here.</p> : (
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
          </section>
        </div>
      </div>
    </>
  );
}

/** Product balance still unpaid: product subtotal minus active deposit and balance payments. */
function projectedLeft(lines: LineRow[], payments: PaymentRow[]): number {
  const sub = subtotalCents(lines);
  const paid = payments.filter((p) => !p.voided_at && p.type !== "shipping").reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0);
  return Math.max(0, sub - paid) / 100;
}

export default timedPage("order", OrderPage);
