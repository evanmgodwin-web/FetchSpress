import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/workspace";
import { STATUSES, STATUS_LABEL, STATUS_TAG, UUID_RE, fmtDate, money, type OrderStatus } from "@/lib/format";
import { orderTotals, subtotalCents } from "@/lib/totals";
import { randomUUID } from "node:crypto";
import { addFreight, recordPayment, setStatus, setTracking, voidPayment } from "../actions";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string; tracking_url: string | null;
  supplier_invoice_number: string | null; production_days: number; production_ends_on: string | null; delivered_on: string | null; cycle_time_days: number | null;
};
type LineRow = { id: string; product_name_snapshot: string; sku_snapshot: string; quantity: number; unit_cost: number | string };
type PaymentRow = { id: string; type: string; amount: number | string; payment_date: string; voided_at: string | null; void_reason: string | null; confirmation_number: string | null };
type FreightRow = { id: string; method: string | null; amount: number | string };

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;

  const orderRes = await supabase.from("orders").select("id, order_number, order_date, status, supplier_id, tracking_url, supplier_invoice_number, production_days, production_ends_on, delivered_on, cycle_time_days").eq("workspace_id", ws).eq("id", id).maybeSingle();
  if (orderRes.error) throw new Error(orderRes.error.message);
  const order = orderRes.data as OrderRow | null;
  if (!order) notFound();

  const [supplierRes, linesRes, paymentsRes, freightRes, receiptRes] = await Promise.all([
    supabase.from("suppliers").select("name").eq("workspace_id", ws).eq("id", order.supplier_id).maybeSingle(),
    supabase.from("order_lines").select("id, product_name_snapshot, sku_snapshot, quantity, unit_cost").eq("workspace_id", ws).eq("order_id", id).order("product_name_snapshot"),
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

  const totals = orderTotals(lines, freight, payments);
  const productsTotal = totals.sub;
  const freightTotal = totals.charge;
  const total = totals.grand;
  const paid = totals.paid;

  return (
    <>
      <div className="pagehead">
        <div>
          <h1 className="mono">{order.order_number}</h1>
          <p className="muted">
            {supplierName} · ordered {fmtDate(order.order_date)} · <span className={STATUS_TAG[order.status]}>{STATUS_LABEL[order.status]}</span>
          </p>
        </div>
        <div className="row">
          {order.status === "delivered" &&
            (receipt ? (
              <>
                <span className="tag ok">Inventory received</span>
                <Link className="btn" href={`/inventory/receipts/${receipt.id}`}>View receipt</Link>
              </>
            ) : (
              <Link className="btn primary" href={`/orders/${order.id}/receive`}>Receive Inventory</Link>
            ))}
          <Link className="btn" href="/orders">Back to orders</Link>
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}

      <div className="grid2">
        <section className="card">
          <h2>Products</h2>
          <div className="tablewrap flat">
            <table>
              <thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Unit cost</th><th className="num">Line total</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td><b>{l.product_name_snapshot}</b><div className="mono muted small">{l.sku_snapshot}</div></td>
                    <td className="num">{l.quantity.toLocaleString("en-US")}</td>
                    <td className="num">{money(l.unit_cost, cur)}</td>
                    <td className="num">{money(subtotalCents([l]) / 100, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="totals">
            <dt>Products</dt><dd>{money(productsTotal, cur)}</dd>
            <dt>Freight{totals.basis === "inferred" ? " (from shipping payments)" : ""}</dt><dd>{totals.basis === "unrecorded" ? <span className="tag warn">Not recorded</span> : money(freightTotal, cur)}</dd>
            <dt><b>Order total</b></dt><dd><b>{money(total, cur)}</b></dd>
            <dt>Paid</dt><dd>{money(paid, cur)}</dd>
            <dt><b>{totals.net < 0 ? "Credit" : "Balance"}</b></dt><dd><b>{order.status === "canceled" ? "—" : money(Math.abs(totals.net), cur)}</b></dd>
          </dl>
          {totals.discrepancy > 0 && <p className="alert" role="status">Shipping payments exceed the entered freight by {money(totals.discrepancy, cur)}. Add or correct a freight charge.</p>}
        </section>

        <div className="stack">
          <section className="card stack">
            <h2>Status</h2>
            <form action={setStatus} className="row">
              <input type="hidden" name="order_id" value={order.id} />
              <select name="status" defaultValue={order.status} aria-label="Order status">
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
              <button type="submit">Update</button>
            </form>
            <dl className="facts">
              <dt>Production days</dt><dd>{order.production_days}</dd>
              <dt>Estimated ready</dt><dd>{fmtDate(order.production_ends_on)}</dd>
              <dt>Delivered</dt><dd>{fmtDate(order.delivered_on)}</dd>
              <dt>Cycle time</dt><dd>{order.cycle_time_days === null ? "—" : `${order.cycle_time_days} days`}</dd>
            </dl>
          </section>
          <section className="card stack">
            <h2>Tracking</h2>
            <form action={setTracking} className="stack">
              <input type="hidden" name="order_id" value={order.id} />
              <input name="tracking_url" type="url" defaultValue={order.tracking_url ?? ""} placeholder="https://carrier.example/track/123" aria-label="Tracking URL" />
              <div className="row">
                <button type="submit">Save</button>
                {order.tracking_url ? <a className="btn" href={order.tracking_url} target="_blank" rel="noopener noreferrer">Track</a> : <span className="btn disabled" aria-disabled="true">Track</span>}
              </div>
            </form>
          </section>
          <section className="card stack">
            <h2>Payments</h2>
            {payments.length === 0 ? <p className="muted">No payments recorded.</p> : (
              <ul className="plain">
                {payments.map((p) => (
                  <li key={p.id} className={p.voided_at ? "voided" : undefined}>
                    <div>
                      {fmtDate(p.payment_date)} · {p.type}{p.confirmation_number ? ` · ${p.confirmation_number}` : ""}{p.voided_at ? ` (voided: ${p.void_reason ?? ""})` : ""}
                      {!p.voided_at && (
                        <form action={voidPayment} className="row voidrow">
                          <input type="hidden" name="order_id" value={order.id} />
                          <input type="hidden" name="payment_id" value={p.id} />
                          <input name="reason" placeholder="Reason to void" aria-label="Reason for voiding this payment" required />
                          <button type="submit">Void</button>
                        </form>
                      )}
                    </div>
                    <b>{money(p.amount, cur)}</b>
                  </li>
                ))}
              </ul>
            )}
            <form action={recordPayment} className="stack">
              <h3>Record a payment</h3>
              <input type="hidden" name="order_id" value={order.id} />
              <input type="hidden" name="idempotency_key" value={randomUUID()} />
              <div className="two">
                <label>Type
                  <select name="type" defaultValue="deposit"><option value="deposit">Deposit</option><option value="balance">Balance</option><option value="shipping">Shipping</option></select>
                </label>
                <label>Amount<input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
              </div>
              <div className="two">
                <label>Date<input name="payment_date" type="date" defaultValue={new Date().toLocaleDateString("en-CA", { timeZone: workspace.timezone })} required /></label>
                <label>Confirmation number<input name="confirmation_number" /></label>
              </div>
              <label>Shipping method (shipping payments only)
                <select name="freight_method" defaultValue=""><option value="">Not shipping</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select>
              </label>
              <button type="submit">Record payment</button>
            </form>
          </section>
          <section className="card stack">
            <h2>Freight</h2>
            {freight.length === 0 ? <p className="muted">No freight charges entered.</p> : (
              <ul className="plain">
                {freight.map((f) => <li key={f.id}><span>{f.method === "express" ? "Express" : f.method === "ocean_freight" ? "Ocean freight" : "Freight"}</span><b>{money(f.amount, cur)}</b></li>)}
              </ul>
            )}
            <form action={addFreight} className="stack">
              <h3>Add a freight charge</h3>
              <input type="hidden" name="order_id" value={order.id} />
              <div className="two">
                <label>Amount<input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
                <label>Method<select name="freight_method" defaultValue=""><option value="">Not set</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select></label>
              </div>
              <button type="submit">Add freight</button>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
