import Link from "next/link";
import { Chip, StatusChip } from "@/components/Chip";
import type { ReactNode } from "react";
import { requireWorkspace } from "@/lib/workspace";
import { addEstimateDates, loadShippingSettings, loadOrders } from "@/lib/orderData";
import { STATUS_LABEL, fmtDate, money } from "@/lib/format";
import { cycleDays, cycleEnd, SOON_DAYS, daysBetween, readyInfo, readyText, rollup, todayIn, type Projected } from "@/lib/forecast";
import { ShopifyHome } from "@/components/ShopifyHome";
import { timedPage } from "@/lib/timingPage";
import { TodoList } from "@/components/TodoList";
import { AiSummary } from "@/components/AiSummary";
import { QvList, QvRow, type RowCell, type RowCol } from "@/components/QvList";
import { ArrowUpRight, Button } from "@/components/Button";
import { Avatar } from "@/components/Avatar";
import { productImageUrls } from "@/lib/thumbs";
import { isCovered, loadOnOrder, onOrderNote } from "@/lib/onOrder";
import { loadSnoozes, snoozeActive } from "@/lib/snooze";
import { SnoozeButton } from "@/components/SnoozeButton";
import { stockLabel } from "@/lib/stock";
import { Greeting } from "@/components/Greeting";
import { ViewCard } from "@/components/ViewCard";
import { orderPace, transitTimes, typicalCycles, type CycleSource } from "@/lib/orderBoard";
import { orderTimeline, type OrderTimeline } from "@/lib/orderTimeline";
import { CollapsibleCard } from "@/components/CollapsibleCard";
import { HomeBoard, PanelActions, type BoardCard, type BoardTile } from "@/components/HomeBoard";
import { summaryEnabled } from "@/lib/aiConfig";
import type { Insight } from "@/lib/aiSummary";
import type { TaskRow } from "@/lib/tasks";

export const dynamic = "force-dynamic";
// The AI summary is written by a server action called from this page; the AI needs longer than the default 10 seconds (decision 181).
export const maxDuration = 60;

type Level = { product_id: string; cartons_on_hand: number; stock_status: string };

async function HomePage() {
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const cur = workspace.currency;
  const fmt = (n: number) => money(n, cur);
  const today = todayIn(workspace.timezone);

  const aiOn = summaryEnabled();
  const [orders, projRes, levelsRes, receiptsRes, productsRes, tasksRes, summaryRes, historyRes] = await Promise.all([
    loadOrders(supabase, ws),
    supabase.from("projected_payments").select("order_id, order_number, supplier_id, due_on, balance_due").eq("workspace_id", ws),
    supabase.from("inventory_levels").select("product_id, cartons_on_hand, stock_status").eq("workspace_id", ws),
    supabase.from("inventory_receipt_summaries").select("order_id").eq("workspace_id", ws),
    supabase.from("products").select("id, name, sku, primary_image_file_id").eq("workspace_id", ws).limit(2000),
    supabase.from("tasks").select("id, title, due_on, status, completed_at, created_at, sort_order").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(500),
    aiOn ? supabase.from("daily_summaries").select("insights, generated_at").eq("workspace_id", ws).eq("summary_date", today).maybeSingle() : Promise.resolve(null),
    supabase.from("orders").select("supplier_id, order_date, cycle_started_on, production_done_on, delivered_on, status").eq("workspace_id", ws).eq("status", "delivered").not("delivered_on", "is", null).limit(2000),
  ]);
  const todaySummary = summaryRes && !summaryRes.error && summaryRes.data ? { insights: summaryRes.data.insights as Insight[], generatedAt: summaryRes.data.generated_at as string } : null;
  const tasks = (tasksRes.error ? null : (tasksRes.data ?? [])) as TaskRow[] | null; // null while the tasks table has not been added to this database yet
  const shippedIds = orders.filter((o) => o.status === "shipped").map((o) => o.id);
  const shippedLines: { order_id: string; product_id: string; quantity: number }[] = [];
  if (shippedIds.length) {
    const { data } = await supabase.from("order_lines").select("order_id, product_id, quantity").eq("workspace_id", ws).in("order_id", shippedIds.slice(0, 200)).limit(5000);
    shippedLines.push(...((data ?? []) as typeof shippedLines));
  }
  const R = rollup((projRes.data ?? []) as Projected[], today);
  const levels = (levelsRes.error ? [] : (levelsRes.data ?? [])) as Level[];
  const received = new Set(((receiptsRes.data ?? []) as { order_id: string }[]).map((r) => r.order_id));
  const productName = new Map<string, string>(((productsRes.data ?? []) as { id: string; name: string; primary_image_file_id: string | null }[]).map((p): [string, string] => [p.id, p.name]));

  const active = orders.filter((o) => o.status !== "canceled");
  const open = orders.filter((o) => ["pending", "in_production", "shipped"].includes(o.status));
  const owing = active.filter((o) => o.totals.net > 0).sort((a, b) => b.totals.net - a.totals.net);
  const owed = owing.reduce((n, o) => n + Math.round(o.totals.net * 100), 0) / 100;
  const noFreight = active.filter((o) => o.totals.basis === "unrecorded");
  const delivered = orders.filter((o) => o.delivered_on);
  // Cycle time counts from the day an order starts (decision 177); a Pending order has none yet
  const cycle = (o: { order_date: string; cycle_started_on: string | null; delivered_on: string | null }) => daysBetween(o.cycle_started_on ?? o.order_date, o.delivered_on ?? today);
  // The average is of delivered orders (decision 287). `cycle` above is how long an order has been open.
  const finished = active.filter((o) => o.status !== "pending" && o.delivered_on);
  const cycleOf = (o: (typeof finished)[number]) => cycleDays(o, today) ?? 0;
  const avgCycle = finished.length ? Math.round(finished.reduce((n, o) => n + cycleOf(o), 0) / finished.length) : null;
  const reorder = levels.filter((l) => l.stock_status === "reorder" || l.stock_status === "out");
  // Low products that an In production or Shipped order already covers are "on order", not to-do (decision 218).
  const oo = await loadOnOrder(supabase, ws, reorder.map((l) => l.product_id), today);
  // Snoozed by the team (decision 248): hidden from Needs an order until the date, or until the product runs out if it was snoozed with stock left.
  const snoozes = await loadSnoozes(supabase, ws);
  const notCovered = reorder.filter((l) => !isCovered(oo.covered.get(l.product_id)));
  const snoozedNow = notCovered.filter((l) => snoozeActive(snoozes.get(l.product_id), today, l.cartons_on_hand));
  const needs = notCovered.filter((l) => !snoozeActive(snoozes.get(l.product_id), today, l.cartons_on_hand));
  // Late orders come first: the thing to do is follow up with the supplier, so they stay under On order with a warning, not under Needs an order.
  const onOrderNow = reorder.filter((l) => isCovered(oo.covered.get(l.product_id))).sort((a, b) => Number(!!oo.covered.get(b.product_id)?.late) - Number(!!oo.covered.get(a.product_id)?.late));
  const lateCount = onOrderNow.filter((l) => oo.covered.get(l.product_id)?.late).length;
  const soon = orders
    .map((o) => ({ o, r: readyInfo(o.status, o.production_ends_on, today, o.production_done_on) }))
    .filter((x) => x.r && (x.r.state === "soon" || x.r.state === "overdue" || x.r.state === "ready"))
    .sort((a, b) => a.r!.end.localeCompare(b.r!.end));
  // The same orders by product, for the card's Product view (decision 311).
  const soonLines: { order_id: string; product_id: string; quantity: number }[] = [];
  if (soon.length) {
    const { data } = await supabase.from("order_lines").select("order_id, product_id, quantity").eq("workspace_id", ws).in("order_id", soon.slice(0, 200).map((x) => x.o.id)).limit(5000);
    soonLines.push(...((data ?? []) as typeof soonLines));
  }
  const link = (o: { id: string; order_number: string }) => <Link key={o.id} className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link>;
  const links = (os: { id: string; order_number: string }[]) => os.flatMap((o, i) => (i ? [", ", link(o)] : [link(o)]));

  const insights: ReactNode[] = [];
  if (orders.length === 0) insights.push("No orders yet. Insights appear once you record one.");
  else {
    if (owing.length) insights.push(<>{fmt(owed)} is still owed across {owing.length} order{owing.length === 1 ? "" : "s"}. The largest balance is {link(owing[0])} with {owing[0].supplier_name}, at {fmt(owing[0].totals.net)}.</>);
    else if (active.length) insights.push("Every active order is paid in full.");
    const running = open.filter((o) => o.status !== "pending");
    if (running.length) {
      const longest = running.slice().sort((a, b) => cycle(b) - cycle(a))[0];
      insights.push(<>{link(longest)} has been open {cycle(longest)} day{cycle(longest) === 1 ? "" : "s"}, the longest of your {running.length} running order{running.length === 1 ? "" : "s"}. It is {STATUS_LABEL[longest.status]}.</>);
    }
    if (noFreight.length) insights.push(<>Freight is not recorded on {links(noFreight)}, so {noFreight.length === 1 ? "its total" : "their totals"} may be understated.</>);
    const disc = active.filter((o) => o.totals.discrepancy > 0);
    if (disc.length) insights.push(<>Shipping payments exceed the entered freight on {links(disc)}.</>);
    const cred = active.filter((o) => o.totals.net < 0);
    if (cred.length) insights.push(<>You hold a credit on {links(cred)}, totalling {fmt(-cred.reduce((n, o) => n + Math.round(o.totals.net * 100), 0) / 100)}.</>);
    const bySupplier = new Map<string, { name: string; cents: number }>();
    for (const o of active) { const e = bySupplier.get(o.supplier_id) ?? { name: o.supplier_name, cents: 0 }; e.cents += Math.round(o.totals.grand * 100); bySupplier.set(o.supplier_id, e); }
    const ranked = [...bySupplier.values()].sort((a, b) => b.cents - a.cents);
    const all = ranked.reduce((n, x) => n + x.cents, 0);
    if (ranked.length === 1 && all > 0) insights.push(`All active orders are with ${ranked[0].name}, worth ${fmt(all / 100)} in total.`);
    else if (ranked.length > 1 && all > 0) insights.push(`${ranked[0].name} is your largest supplier, with ${fmt(ranked[0].cents / 100)} (${Math.round((ranked[0].cents / all) * 100)}%) of ${fmt(all / 100)} on active orders.`);
    if (needs.length) insights.push(<>Reorder soon: {needs.flatMap((l, i) => [i ? ", " : "", <Link key={l.product_id} href="/inventory">{productName.get(l.product_id) ?? "A product"}</Link>, ` (${l.cartons_on_hand <= 0 ? "out of stock" : "1 carton left"})`])}.</>);
    if (onOrderNow.length) insights.push(`${onOrderNow.length} low product${onOrderNow.length === 1 ? " is" : "s are"} already on order and waiting to arrive${lateCount ? `, ${lateCount} on an order that is late` : ""}.`);
    const cartons = levels.reduce((n, l) => n + l.cartons_on_hand, 0);
    const stocked = levels.filter((l) => l.cartons_on_hand > 0).length;
    if (levels.some((l) => l.stock_status !== "none")) insights.push(`${cartons} carton${cartons === 1 ? "" : "s"} on hand across ${stocked} product${stocked === 1 ? "" : "s"}.`);
    const unreceived = orders.filter((o) => o.status === "delivered" && !received.has(o.id));
    if (unreceived.length) insights.push(<>{links(unreceived)} {unreceived.length === 1 ? "is" : "are"} delivered but not yet received into inventory.</>);
    insights.push(finished.length ? `${finished.length} order${finished.length === 1 ? " has" : "s have"} been delivered, averaging ${avgCycle} days.` : "No orders have been delivered yet, so there is no average cycle time.");
  }

  const hour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: workspace.timezone })) % 24;
  const period = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  // Arriving soon: everything that has shipped and not yet been delivered, counted in products (decision 190)
  await addEstimateDates(supabase, ws, orders);
  const shipped = orders.filter((o) => o.status === "shipped");
  const arriving = new Map<string, { products: number; units: number }>();
  const arrivingProducts = new Set<string>();
  for (const l of shippedLines) {
    const e = arriving.get(l.order_id) ?? { products: 0, units: 0 };
    e.products += 1; e.units += l.quantity; arriving.set(l.order_id, e);
    arrivingProducts.add(l.product_id);
  }
  // Product pictures for the Reorder soon rows (decision 192)
  const fileOf = new Map(((productsRes.data ?? []) as { id: string; primary_image_file_id: string | null }[]).map((p) => [p.id, p.primary_image_file_id]));
  const reorderIds = reorder.map((l) => l.product_id);
  const wantImages = [...new Set([...reorderIds, ...shippedLines.map((l) => l.product_id), ...soonLines.map((l) => l.product_id)])].slice(0, 400);
  const images = await productImageUrls(supabase, ws, wantImages.map((id) => ({ id, primary_image_file_id: fileOf.get(id) ?? null })));
  // Estimated arrival of each shipped order: the "Typical end" the Orders Gantt draws (start of the cycle plus the supplier's typical cycle).
  const typical = typicalCycles((historyRes.data ?? []) as CycleSource[]);
  const transit = transitTimes(await loadShippingSettings(supabase, ws), (historyRes.data ?? []) as CycleSource[]);
  const arrivalOf = new Map<string, string | null>(shipped.map((o): [string, string | null] => [o.id, orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? null, transit.get(o.supplier_id) ?? null).arrival]));
  const timelineOf = new Map<string, OrderTimeline>(open.map((o): [string, OrderTimeline] => [o.id, orderTimeline(o.status, orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? null, transit.get(o.supplier_id) ?? null), o.delivered_on)]));
  const orderById = new Map<string, (typeof shipped)[number]>(shipped.map((o): [string, (typeof shipped)[number]] => [o.id, o]));
  const arrivalLines = shippedLines.filter((l) => orderById.has(l.order_id)).sort((a, b) => (arrivalOf.get(a.order_id) ?? "9999").localeCompare(arrivalOf.get(b.order_id) ?? "9999") || (productName.get(a.product_id) ?? "").localeCompare(productName.get(b.product_id) ?? ""));
  const sku = new Map(((productsRes.data ?? []) as { id: string; sku: string | null }[]).map((p): [string, string] => [p.id, p.sku ?? ""]));
  const soonById = new Map(soon.map((x) => [x.o.id, x]));
  const soonProducts = soonLines.filter((l) => soonById.has(l.order_id)).sort((a, b) => soonById.get(a.order_id)!.r!.end.localeCompare(soonById.get(b.order_id)!.r!.end) || (productName.get(a.product_id) ?? "").localeCompare(productName.get(b.product_id) ?? ""));
  // The suppliers of the low products, for the Supplier column of Reorder soon
  const supplierOf = new Map<string, string[]>();
  if (reorderIds.length) {
    const [prices, names] = await Promise.all([
      supabase.from("supplier_products").select("product_id, supplier_id, created_at").eq("workspace_id", ws).is("archived_at", null).in("product_id", reorderIds.slice(0, 200)).order("created_at"),
      supabase.from("suppliers").select("id, name").eq("workspace_id", ws),
    ]);
    const nameOf = new Map(((names.data ?? []) as { id: string; name: string }[]).map((x): [string, string] => [x.id, x.name]));
    for (const r of (prices.data ?? []) as { product_id: string; supplier_id: string }[]) {
      const n = nameOf.get(r.supplier_id);
      const list = supplierOf.get(r.product_id) ?? [];
      if (n && !list.includes(n)) supplierOf.set(r.product_id, [...list, n]);
    }
  }
  const finishingProducts = new Set(soonProducts.map((l) => l.product_id)).size;
  const supplierText = (id: string) => { const [first, ...more] = supplierOf.get(id) ?? []; return first ? (more.length ? `${first} +${more.length}` : first) : "—"; };
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const tiles: BoardTile[] = [
    { id: "open", label: "Open orders", value: open.length, sub: "pending, in production or shipped", tone: "info", panel: "home-open" },
    { id: "reorder", label: "Reorder soon", value: needs.length, sub: `products down to their last carton or out${onOrderNow.length ? ` · +${onOrderNow.length} on order${lateCount ? ` (${lateCount} late)` : ""}` : ""}${snoozedNow.length ? ` · ${snoozedNow.length} snoozed` : ""}`, tone: needs.length ? "alert" : "warn", panel: "home-reorder" },
    { id: "finishing", label: "Finishing soon", value: finishingProducts, sub: soon.length ? `${plural(soon.length, "order")} within ${SOON_DAYS} business days of the estimated ship date` : "nothing finishing soon", tone: "warn", panel: "home-finishing" },
    { id: "arriving", label: "Arriving soon", value: arrivingProducts.size, sub: shipped.length ? `${plural(shipped.length, "shipped order")}, not yet delivered` : "nothing has shipped", tone: "info", panel: "home-arriving" },
    { id: "freight", label: "Freight to record", value: noFreight.length, sub: "active orders without freight", tone: "warn", panel: "home-freight" },
    { id: "cycle", label: "Average cycle time", value: avgCycle === null ? "—" : `${avgCycle} day${avgCycle === 1 ? "" : "s"}`, sub: finished.length ? `${finished.length} finished (running orders excluded)` : "none finished yet", tone: "good", panel: "home-cycle" },
    { id: "owed", label: "Still owed", value: fmt(owed), sub: "across active orders", tone: "warn", panel: "home-owed" },
    { id: "due30", label: "Due in 30 days", value: fmt(R.sum30), sub: "projected product balances", tone: "info", panel: "home-due30" },
  ];

  // Every list on a Home card is the app's list row (decision 270): the full row where the card is wide, the summary row where it is narrow.
  const LIMIT = 10;
  type Order = (typeof orders)[number];
  type Line = { sub?: ReactNode; cells?: RowCell[]; figure: ReactNode; low?: boolean; action?: ReactNode };
  const SUPPLIER: RowCol = { head: "Supplier", w: 140 };
  const orderList = (os: Order[], { head, cols, action, empty, line }: { head: string; cols: RowCol[]; action?: boolean; empty: string; line: (o: Order) => Line }) => os.length ? (
    <>
      <QvList label={`Orders, ${head}`} head={["Order", head]} fit={{ cols, action }}>
        {os.slice(0, LIMIT).map((o) => {
          const l = line(o);
          return <QvRow key={o.id} fit id={o.id} label={o.order_number} href={`/orders/${o.id}`} leading={<Avatar name={o.supplier_name} />} name={o.order_number}
            aside={<span className="qvshort">{fmtDate(o.order_date)}</span>} sub={l.sub ?? o.supplier_name} fullSub={fmtDate(o.order_date)}
            cols={cols} cells={l.cells} figure={l.figure} low={l.low} chip={<StatusChip status={o.status} />} action={l.action} />;
        })}
      </QvList>
      {os.length > LIMIT && <p className="muted small" style={{ marginTop: 8 }}>and {os.length - LIMIT} more. <Link href="/orders">Open Orders</Link></p>}
    </>
  ) : <p className="muted">{empty}</p>;
  const balance = (o: Order) => o.totals.net < 0 ? `${fmt(-o.totals.net)} credit` : o.totals.grand > 0 ? fmt(o.totals.net) : "—";
  const shipFigure = (r: NonNullable<ReturnType<typeof readyInfo>>) => r.state === "ready" ? "Ready to ship" : r.state === "overdue" ? `${plural(r.late, "day")} over` : r.left === 0 ? "Today" : fmtDate(r.end);
  const picture = (id: string, name: string) => images.get(id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} />;
  const stock = (cartons: number) => stockLabel(cartons);
  const pin = (id: string, extra?: ReactNode) => <span className="cc-actions">{extra}<PanelActions id={id} /></span>;
  const orderOf = new Map(orders.map((o) => [o.id, o]));

  const panels: BoardCard[] = [
    { id: "home-open", label: "Open orders", node: (
      <CollapsibleCard id="home-open" heading="Open orders" hint={plural(open.length, "order")} aside={pin("home-open", <Link href="/orders">Orders</Link>)}>
        {orderList(open, { head: "Balance", cols: [SUPPLIER], empty: "Nothing in the pipeline.", line: (o) => ({ cells: [{ v: o.supplier_name }], figure: balance(o) }) })}
      </CollapsibleCard>
    ) },
    { id: "home-reorder", label: "Reorder soon", node: (
      <CollapsibleCard id="home-reorder" heading="Reorder soon" aside={pin("home-reorder", <Link href="/inventory">Inventory</Link>)} hint={[plural(needs.length, "product"), onOrderNow.length ? `${onOrderNow.length} on order` : "", snoozedNow.length ? `${snoozedNow.length} snoozed` : ""].filter(Boolean).join(" · ")}>
        {needs.length ? (
          <QvList label="Needs an order" head={["Product", "On hand"]} fit={{ cols: [SUPPLIER], action: true }}>
            {needs.map((l) => {
              const name = productName.get(l.product_id) ?? "A product";
              const pend = oo.pending.get(l.product_id);
              return (
                <QvRow key={l.product_id} fit id={l.product_id} label={name} href={`/catalogue/${l.product_id}`} leading={picture(l.product_id, name)} name={name}
                  sub={pend ? <>{sku.get(l.product_id)} · in pending <Link className="mono" href={`/orders/${pend.order_id}`}>{pend.number}</Link></> : sku.get(l.product_id)}
                  cols={[SUPPLIER]} cells={[{ v: supplierText(l.product_id) }]} figure={stock(l.cartons_on_hand)} low flag chip={<Chip tone="bad">{l.cartons_on_hand <= 0 ? "Out of stock" : "Reorder"}</Chip>}
                  action={pend ? <Button href={`/orders/${pend.order_id}`}>View Order</Button> : <Button href={`/orders/new?product=${l.product_id}`}>New Order</Button>}
                  slot={<SnoozeButton productId={l.product_id} cartons={l.cartons_on_hand} />} swipe={{ productId: l.product_id, cartons: l.cartons_on_hand, name }} />
              );
            })}
          </QvList>
        ) : <p className="muted">{onOrderNow.length ? "Nothing needs a new order. What is low is already on order." : snoozedNow.length ? "Nothing needs reordering right now. The rest is snoozed." : "Nothing needs reordering."}</p>}
        {onOrderNow.length > 0 && (
          <>
            <p className="small" style={{ margin: "16px 0 8px", fontWeight: 600 }}>On order ({onOrderNow.length}) <span className="muted" style={{ fontWeight: 400 }}>still low, waiting for the order to arrive{lateCount ? `. ${lateCount} ${lateCount === 1 ? "is" : "are"} late: follow up with the supplier` : ""}</span></p>
            <QvList label="On order" head={["Product", "On hand"]} fit={{ cols: [{ head: "Order", w: 140 }], action: true }}>
              {onOrderNow.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const o = oo.covered.get(l.product_id)!;
                return (
                  <QvRow key={l.product_id} fit id={l.product_id} label={name} href={`/catalogue/${l.product_id}`} leading={picture(l.product_id, name)} name={name} sub={sku.get(l.product_id)}
                    cols={[{ head: "Order", w: 140 }]} cells={[{ v: <Link className="mono" href={`/orders/${o.order_id}`} data-tip={onOrderNote(o, fmtDate)}>{o.number}</Link> }]}
                    figure={stock(l.cartons_on_hand)} low flag chip={<Chip tone={o.late ? "bad" : "info"}>{o.late ? "Late" : o.status === "shipped" ? "Arriving" : "On order"}</Chip>}
                    action={<Button href={`/orders/${o.order_id}`}>View Order</Button>} />
                );
              })}
            </QvList>
          </>
        )}
        {snoozedNow.length > 0 && (
          <details className="snzgroup">
            <summary><span><b>Snoozed ({snoozedNow.length})</b> <span className="muted">hidden from the list until the date, or until the product runs out</span></span></summary>
            <QvList label="Snoozed" head={["Product", "On hand"]} fit={{ cols: [{ head: "Snoozed until", w: 140 }], action: true }}>
              {snoozedNow.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const z = snoozes.get(l.product_id)!;
                return (
                  <QvRow key={l.product_id} fit id={l.product_id} label={name} href={`/catalogue/${l.product_id}`} leading={picture(l.product_id, name)} name={name}
                    sub={<>Snoozed until {fmtDate(z.until)}</>} fullSub={<>{sku.get(l.product_id)}{z.by ? ` · by ${z.by}` : ""}</>}
                    cols={[{ head: "Snoozed until", w: 140 }]} cells={[{ v: fmtDate(z.until) }]} figure={stock(l.cartons_on_hand)} low chip={<Chip tone={l.cartons_on_hand <= 0 ? "bad" : "warn"}>Snoozed</Chip>}
                    action={<SnoozeButton productId={l.product_id} cartons={l.cartons_on_hand} snoozed />} />
                );
              })}
            </QvList>
          </details>
        )}
      </CollapsibleCard>
    ) },
    { id: "home-finishing", label: "Finishing soon", node: (
      <ViewCard id="home-finishing" heading="Finishing soon" hint={plural(finishingProducts, "product")} aside={pin("home-finishing", <Link href="/orders">Orders</Link>)}
          orders={orderList(soon.map((x) => x.o), { head: "Ship date", cols: [SUPPLIER, { head: "Pieces", w: 80 }], action: true, empty: `Nothing finishing in the next ${SOON_DAYS} business days.`, line: (o) => {
            const r = soonById.get(o.id)!.r!;
            const pieces = soonLines.filter((l) => l.order_id === o.id).reduce((n, l) => n + l.quantity, 0);
            return { cells: [{ v: o.supplier_name }, { v: pieces, num: true }], figure: shipFigure(r), low: r.state === "overdue", action: <Button href={`/orders/${o.id}`}>View Order</Button> };
          } })}
          products={soonProducts.length ? (
            <QvList label="Finishing products" head={["Product", "Ship date"]} fit={{ cols: [{ head: "Order", w: 100 }, { head: "Pieces", w: 80 }], action: true }}>
              {soonProducts.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const { o, r } = soonById.get(l.order_id)!;
                const late = r!.state === "overdue";
                return (
                  <QvRow key={`${l.order_id}:${l.product_id}`} fit id={l.product_id} label={name} href={`/catalogue/${l.product_id}`} leading={picture(l.product_id, name)} name={name}
                    sub={<><Link className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link> · {plural(l.quantity, "piece")}</>} fullSub={sku.get(l.product_id)}
                    cols={[{ head: "Order", w: 100 }, { head: "Pieces", w: 80 }]} cells={[{ v: <Link className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link> }, { v: l.quantity, num: true }]}
                    figure={shipFigure(r!)} low={late} chip={<Chip tone={late ? "bad" : r!.state === "ready" ? "info" : "warn"}>{late ? "Late" : r!.state === "ready" ? "Ready" : "Finishing"}</Chip>}
                    action={<Button href={`/orders/${o.id}`}>View Order</Button>} />
                );
              })}
            </QvList>
          ) : <p className="muted">Nothing finishing in the next {SOON_DAYS} business days.</p>}
      />
    ) },
    { id: "home-arriving", label: "Arriving soon", node: (
      <ViewCard id="home-arriving" heading="Arriving soon" hint={plural(arrivingProducts.size, "product")} aside={pin("home-arriving", <Link href="/orders">Orders</Link>)}
          orders={orderList(shipped, { head: "Est. arrival", cols: [SUPPLIER, { head: "Pieces", w: 80 }], action: true, empty: "Nothing has shipped yet.", line: (o) => {
            const a = arriving.get(o.id) ?? { products: 0, units: 0 };
            const tl = timelineOf.get(o.id);
            const late = !!tl?.date && (daysBetween(today, tl.date) < 0 || tl.tone === "over");
            return { cells: [{ v: o.supplier_name }, { v: a.units, num: true }], figure: tl?.date ? fmtDate(tl.date) : "—", low: late, action: <Button href={o.tracking_url ?? `/orders/${o.id}`} external disabled={!o.tracking_url} tip={o.tracking_url ? undefined : "Add tracking on the order page"} icon={<ArrowUpRight />}>Track</Button> };
          } })}
          products={arrivalLines.length ? (
            <QvList label="Arriving products" head={["Product", "Est. arrival"]} fit={{ cols: [{ head: "Order", w: 100 }, { head: "Pieces", w: 80 }], action: true }}>
              {arrivalLines.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const o = orderById.get(l.order_id)!;
                const tl = timelineOf.get(l.order_id);
                const late = tl?.tone === "over";
                return (
                  <QvRow key={`${l.order_id}:${l.product_id}`} fit id={l.product_id} label={name} href={`/catalogue/${l.product_id}`} leading={picture(l.product_id, name)} name={name}
                    sub={<><Link className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link> · {plural(l.quantity, "piece")}</>} fullSub={sku.get(l.product_id)}
                    cols={[{ head: "Order", w: 100 }, { head: "Pieces", w: 80 }]} cells={[{ v: <Link className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link> }, { v: l.quantity, num: true }]}
                    figure={tl?.date ? fmtDate(tl.date) : "—"} low={late} chip={<Chip tone={late ? "bad" : "info"}>{late ? "Late" : "Arriving"}</Chip>}
                    action={<Button href={`/orders/${o.id}`}>View Order</Button>} />
                );
              })}
            </QvList>
          ) : <p className="muted">Nothing has shipped yet.</p>}
      />
    ) },
    { id: "home-freight", label: "Freight to record", node: (
      <CollapsibleCard id="home-freight" heading="Freight to record" hint={plural(noFreight.length, "order")} aside={pin("home-freight", <Link href="/orders">Orders</Link>)}>
        {orderList(noFreight, { head: "Total", cols: [SUPPLIER], action: true, empty: "Freight is recorded on every active order.", line: (o) => ({ cells: [{ v: o.supplier_name }], figure: o.totals.grand > 0 ? fmt(o.totals.grand) : "—", action: <Button href={`/orders/${o.id}`}>Add freight</Button> }) })}
      </CollapsibleCard>
    ) },
    { id: "home-cycle", label: "Average cycle time", node: (
      <CollapsibleCard id="home-cycle" heading="Average cycle time" hint={avgCycle === null ? undefined : `${avgCycle} day${avgCycle === 1 ? "" : "s"}`} aside={pin("home-cycle", <Link href="/orders">Orders</Link>)}>
        {orderList(finished.slice().sort((a, b) => cycleEnd(b)!.localeCompare(cycleEnd(a)!)), { head: "Cycle", cols: [SUPPLIER, { head: "Finished", w: 100 }, { head: "vs average", w: 100 }], empty: "Nothing has finished production yet, so there is no average.", line: (o) => ({
          cells: [{ v: o.supplier_name }, { v: fmtDate(cycleEnd(o)!) }, { v: avgCycle === null || cycleOf(o) === avgCycle ? "On average" : `${plural(Math.abs(cycleOf(o) - avgCycle), "day")} ${cycleOf(o) < avgCycle ? "under" : "over"}` }],
          figure: plural(cycleOf(o), "day") }) })}
      </CollapsibleCard>
    ) },
    { id: "home-owed", label: "Still owed", node: (
      <CollapsibleCard id="home-owed" heading="Still owed" hint={fmt(owed)} aside={pin("home-owed", <Link href="/finances">Finances</Link>)}>
        {orderList(owing, { head: "Balance", cols: [SUPPLIER, { head: "Total", w: 100 }], empty: "Every active order is paid in full.", line: (o) => ({ cells: [{ v: o.supplier_name }, { v: fmt(o.totals.grand), num: true }], figure: balance(o) }) })}
      </CollapsibleCard>
    ) },
    { id: "home-due30", label: "Due in 30 days", node: (
      <CollapsibleCard id="home-due30" heading="Due in 30 days" hint={fmt(R.sum30)} aside={pin("home-due30", <Link href="/finances">Finances</Link>)}>
        {R.past.length + R.n30.length ? (
          <>
            <p className="muted small" style={{ marginBottom: 8 }}>{fmt(R.sum30)} across {plural(R.n30.length, "order")}{R.past.length ? ` · ${fmt(R.sumPast)} already past due` : ""}</p>
            <QvList label="Balances due" head={["Order", "Due"]} fit={{ cols: [SUPPLIER, { head: "Due date", w: 100 }] }}>
              {[...R.past, ...R.n30].map((d) => {
                const o = orderOf.get(d.order_id);
                const past = d.due_on < today;
                return (
                  <QvRow key={d.order_id} fit id={d.order_id} label={d.order_number} href={`/orders/${d.order_id}`} leading={<Avatar name={o?.supplier_name ?? d.order_number} />} name={d.order_number}
                    aside={o ? <span className="qvshort">{fmtDate(o.order_date)}</span> : undefined}
                    sub={<>{o?.supplier_name}{o ? " · " : ""}<span className={past ? "lowstock" : undefined}>{past ? "was due" : "due"} {fmtDate(d.due_on)}</span></>} fullSub={o ? fmtDate(o.order_date) : ""}
                    cols={[SUPPLIER, { head: "Due date", w: 100 }]} cells={[{ v: o?.supplier_name }, { v: fmtDate(d.due_on), red: past }]} figure={fmt(d.due)} chip={o ? <StatusChip status={o.status} /> : undefined} />
                );
              })}
            </QvList>
          </>
        ) : <p className="muted">No product balances are due in the next 30 days.</p>}
      </CollapsibleCard>
    ) },
  ];
  const fixed: BoardCard[] = [
    { id: "home-summary", label: "Daily summary", node: (
          <CollapsibleCard id="home-summary" heading="Daily summary" className="ai-panel" asideOpenOnly aside={<span className="muted small">{aiOn ? "Written by AI once a day from your live data" : "Worked out from your orders each time you open Home"}</span>}>
            <AiSummary initial={todaySummary} enabled={aiOn && !(summaryRes && summaryRes.error)} tasksReady={!!tasks}
              fallback={insights} />
          </CollapsibleCard>
        ) },
    ...(tasks ? [{ id: "home-todo", label: "To-do", node: <TodoList tasks={tasks} today={today} /> }] : []),
  ];

  return (
    <>
      <div className="pagehead">
        <div>
          <Greeting period={period} today={today} />
          <p className="muted">{open.length ? `${open.length} order${open.length === 1 ? " is" : "s are"} still on the move.` : "Nothing in the pipeline. Enjoy the quiet."}</p>
        </div>
      </div>
      <ShopifyHome />
      <HomeBoard tiles={tiles} panels={panels} fixed={fixed} />
    </>
  );
}

export default timedPage("home", HomePage);
