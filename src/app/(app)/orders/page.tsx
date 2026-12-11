import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { loadOrders } from "@/lib/orderData";
import { STATUS_LABEL, STATUS_TAG, fmtDate, money } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "all" } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const all = await loadOrders(supabase, workspace.id);
  const orders = status === "all" ? all : all.filter((o) => o.status === status);
  const filters: [string, string][] = [["all", "All"], ["in_production", "In production"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["pending", "Pending"], ["canceled", "Canceled"]];

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Orders</h1>
          <p className="muted">{all.length} purchase order{all.length === 1 ? "" : "s"}</p>
        </div>
        <Link className="btn primary" href="/orders/new">New order</Link>
      </div>
      <div className="chips" role="group" aria-label="Filter by status">
        {filters.map(([key, label]) => (
          <Link key={key} href={key === "all" ? "/orders" : `/orders?status=${key}`} className={`chip${status === key ? " on" : ""}`} aria-current={status === key ? "true" : undefined}>
            {label}
          </Link>
        ))}
      </div>
      {orders.length === 0 ? (
        <div className="empty">{all.length === 0 ? "No orders yet. Use New order to create your first one." : "No orders with this status."}</div>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr><th>Order</th><th>Supplier</th><th>Date</th><th>Status</th><th className="num">Total</th><th className="num">Balance</th><th>Tracking</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const t = o.totals.grand;
                const balance = o.status === "canceled" ? null : o.totals.net;
                return (
                  <tr key={o.id}>
                    <td><Link href={`/orders/${o.id}`} className="mono"><b>{o.order_number}</b></Link></td>
                    <td>{o.supplier_name}</td>
                    <td>{fmtDate(o.order_date)}</td>
                    <td><span className={STATUS_TAG[o.status]}>{STATUS_LABEL[o.status]}</span></td>
                    <td className="num">{money(t, workspace.currency)}{o.totals.basis === "unrecorded" && o.status !== "canceled" && <span className="tag warn" title="No freight entered or paid yet">Freight?</span>}</td>
                    <td className="num">{balance === null ? "—" : money(balance, workspace.currency)}</td>
                    <td>
                      {o.tracking_url ? (
                        <a className="btn" href={o.tracking_url} target="_blank" rel="noopener noreferrer">Track</a>
                      ) : (
                        <span className="btn disabled" aria-disabled="true">Track</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
