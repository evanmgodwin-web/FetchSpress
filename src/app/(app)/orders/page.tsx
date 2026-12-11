import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { STATUS_LABEL, STATUS_TAG, fmtDate, money, type OrderStatus } from "@/lib/format";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string;
  tracking_url: string | null; production_ends_on: string | null;
};
type Amount = { order_id: string; amount: number | string; voided_at?: string | null };
type LineRow = { order_id: string; quantity: number; unit_cost: number | string };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "all" } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const [ordersRes, suppliersRes, linesRes, freightRes, paymentsRes] = await Promise.all([
    supabase.from("orders").select("id, order_number, order_date, status, supplier_id, tracking_url, production_ends_on").eq("workspace_id", ws).order("order_date", { ascending: false }).limit(500),
    supabase.from("suppliers").select("id, name").eq("workspace_id", ws),
    supabase.from("order_lines").select("order_id, quantity, unit_cost").eq("workspace_id", ws).limit(5000),
    supabase.from("order_freight_charges").select("order_id, amount").eq("workspace_id", ws).limit(5000),
    supabase.from("payments").select("order_id, amount, voided_at").eq("workspace_id", ws).limit(5000),
  ]);
  if (ordersRes.error) throw new Error(`Could not load orders: ${ordersRes.error.message}`);

  const suppliers = new Map<string, string>(((suppliersRes.data ?? []) as { id: string; name: string }[]).map((s): [string, string] => [s.id, s.name]));
  const total = new Map<string, number>();
  const add = (m: Map<string, number>, id: string, n: number) => m.set(id, (m.get(id) ?? 0) + n);
  ((linesRes.data ?? []) as LineRow[]).forEach((l) => add(total, l.order_id, l.quantity * Number(l.unit_cost)));
  ((freightRes.data ?? []) as Amount[]).forEach((f) => add(total, f.order_id, Number(f.amount)));
  const paid = new Map<string, number>();
  ((paymentsRes.data ?? []) as Amount[]).filter((p) => !p.voided_at).forEach((p) => add(paid, p.order_id, Number(p.amount)));

  const all = (ordersRes.data ?? []) as OrderRow[];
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
                const t = total.get(o.id) ?? 0;
                const balance = o.status === "canceled" ? null : t - (paid.get(o.id) ?? 0);
                return (
                  <tr key={o.id}>
                    <td><Link href={`/orders/${o.id}`} className="mono"><b>{o.order_number}</b></Link></td>
                    <td>{suppliers.get(o.supplier_id) ?? "—"}</td>
                    <td>{fmtDate(o.order_date)}</td>
                    <td><span className={STATUS_TAG[o.status]}>{STATUS_LABEL[o.status]}</span></td>
                    <td className="num">{money(t, workspace.currency)}</td>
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
