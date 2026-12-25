import type { SupabaseClient } from "@supabase/supabase-js";
import { LiveSearch } from "@/components/LiveSearch";
import { SearchRow } from "@/components/SearchRow";
import { OrderGantt } from "@/components/OrderGantt";
import { OrderBoard, type BoardColumn, type BoardOrder } from "@/components/OrderBoard";
import { loadOrderThumbs } from "@/lib/orderThumbs";
import { addTypedDates, loadOrdersPage, loadShippingSettings, type OrderFinance } from "@/lib/orderData";
import { arrivalShift, orderPace, sortForColumn, transitTimes, typicalCycles, type CycleSource } from "@/lib/orderBoard";
import { STATUS_LABEL, fmtDate, type OrderStatus } from "@/lib/format";
import { searchText } from "@/lib/liveSearch";

const OPEN_LIMIT = 200;
const DELIVERED_SHOWN = 12;

/** The data behind the Orders board (decision 214): every open order, the latest delivered ones, and each supplier's real average cycle. */
export async function OrdersBoardData({ supabase, workspace, today }: { supabase: SupabaseClient; workspace: { id: string; currency: string }; today: string }) {
  const [pending, production, shipped, delivered, history, deliveredCount, canceledCount] = await Promise.all([
    loadOrdersPage(supabase, workspace.id, { status: "pending", limit: OPEN_LIMIT, withProducts: true }),
    loadOrdersPage(supabase, workspace.id, { status: "in_production", limit: OPEN_LIMIT, withProducts: true }),
    loadOrdersPage(supabase, workspace.id, { status: "shipped", limit: OPEN_LIMIT, withProducts: true }),
    loadOrdersPage(supabase, workspace.id, { status: "delivered", limit: DELIVERED_SHOWN, withProducts: true }),
    supabase.from("orders").select("supplier_id, order_date, cycle_started_on, production_done_on, delivered_on, status").eq("workspace_id", workspace.id).eq("status", "delivered").not("delivered_on", "is", null).limit(2000),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("status", "delivered"),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("status", "canceled"),
  ]);
  const typical = typicalCycles((history.data ?? []) as CycleSource[]);
  const shown = [pending, production, shipped, delivered].flatMap((r) => r.orders);
  const thumbs = await loadOrderThumbs(supabase, workspace.id, shown.map((o) => o.id));

  const transit = transitTimes(await loadShippingSettings(supabase, workspace.id), (history.data ?? []) as CycleSource[]);
  await addTypedDates(supabase, workspace.id, columns.flatMap((c) => c.orders));
  const pace = (o: OrderFinance) => orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? null, transit.get(o.supplier_id) ?? null);

  const toCard = (o: OrderFinance): BoardOrder => ({
    id: o.id, number: o.order_number, status: o.status as OrderStatus, supplier: o.supplier_name, orderDate: o.order_date, start: o.cycle_started_on ?? o.order_date, deliveredOn: o.delivered_on,
    trackingUrl: o.tracking_url, docs: (o.documents ?? []).length, grand: o.totals.grand, paid: o.totals.paid, net: o.totals.net,
    freightUnrecorded: o.totals.basis === "unrecorded", items: o.items ?? [], thumbs: thumbs.get(o.id) ?? null,
    pace: pace(o),
    shift: arrivalShift(pace(o), o.production_ends_on, fmtDate),
    hay: searchText(o.order_number, o.supplier_name, STATUS_LABEL[o.status as OrderStatus], o.order_date, o.product_text, o.supplier_invoice_number),
  });
  const col = (key: string, label: string, list: OrderFinance[], extra?: Partial<BoardColumn>): BoardColumn => ({
    key, label, orders: sortForColumn(key, list.map(toCard)), ...extra,
  });
  const deliveredTotal = deliveredCount.count ?? delivered.total;
  const columns: BoardColumn[] = [
    col("pending", "Pending", pending.orders, { hint: "not started" }),
    col("in_production", "In production", production.orders, { hint: "running over first" }),
    col("shipped", "Shipped", shipped.orders),
    col("delivered", "Delivered", delivered.orders, { hint: "latest", more: deliveredTotal > DELIVERED_SHOWN ? { href: "/orders?status=delivered", label: `All ${deliveredTotal} delivered orders` } : undefined }),
  ];
  return { columns, canceled: canceledCount.count ?? 0, currency: workspace.currency };
}

export async function OrdersGanttView(props: Parameters<typeof OrdersBoardData>[0] & { query?: string }) {
  const { columns, canceled, currency } = await OrdersBoardData(props);
  const orders = columns.flatMap((c) => c.orders);
  return (
    <>
      <SearchRow>
        <LiveSearch initial={props.query ?? ""} placeholder="Search order, invoice, supplier, product or status" label="Search orders" emptyText="No orders match" />
      </SearchRow>
      {orders.length === 0 ? <div className="empty">No orders yet. Use New order to create your first one.</div> : <OrderGantt orders={orders} currency={currency} today={props.today} query={props.query ?? ""} />}
      <div className="empty" data-live-empty data-hide />
      {canceled > 0 && <p className="muted small" style={{ marginTop: 12 }}>{canceled} canceled order{canceled === 1 ? "" : "s"} are not shown. <a href="/orders?status=canceled">View canceled</a></p>}
    </>
  );
}

export async function OrdersBoardView(props: Parameters<typeof OrdersBoardData>[0] & { query?: string }) {
  const { columns, canceled, currency } = await OrdersBoardData(props);
  const total = columns.reduce((n, c) => n + c.orders.length, 0);
  return (
    <>
      <SearchRow>
        <LiveSearch initial={props.query ?? ""} placeholder="Search order, invoice, supplier, product or status" label="Search orders" emptyText="No orders match" />
      </SearchRow>
      {total === 0 ? <div className="empty">No orders yet. Use New order to create your first one.</div> : <OrderBoard columns={columns} currency={currency} query={props.query ?? ""} />}
      <div className="empty" data-live-empty data-hide />
      {canceled > 0 && <p className="muted small" style={{ marginTop: 12 }}>{canceled} canceled order{canceled === 1 ? "" : "s"} are not shown on the board. <a href="/orders?status=canceled">View canceled</a></p>}
    </>
  );
}
