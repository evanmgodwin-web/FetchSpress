import Link from "next/link";
import { Chip, StatusChip } from "@/components/Chip";
import type { ReactNode } from "react";
import { requireWorkspace } from "@/lib/workspace";
import { loadOrders } from "@/lib/orderData";
import { STATUS_LABEL, fmtDate, money } from "@/lib/format";
import { SOON_DAYS, daysBetween, readyInfo, readyText, rollup, todayIn, type Projected } from "@/lib/forecast";
import { timedPage } from "@/lib/timingPage";
import { TodoList } from "@/components/TodoList";
import { AiSummary } from "@/components/AiSummary";
import { RowCard, RowCardList } from "@/components/RowCard";
import { Button } from "@/components/Button";
import { Avatar } from "@/components/Avatar";
import { OrderFigure } from "@/components/OrderFigure";
import { productImageUrls } from "@/lib/thumbs";
import { isCovered, loadOnOrder, onOrderNote } from "@/lib/onOrder";
import { loadSnoozes, snoozeActive } from "@/lib/snooze";
import { SnoozeButton } from "@/components/SnoozeButton";
import { Greeting } from "@/components/Greeting";
import { ArrivingCard } from "@/components/ArrivingCard";
import { orderPace, typicalCycles, type CycleSource } from "@/lib/orderBoard";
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
    supabase.from("products").select("id, name, primary_image_file_id").eq("workspace_id", ws).limit(2000),
    supabase.from("tasks").select("id, title, due_on, status, completed_at, created_at, sort_order").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(500),
    aiOn ? supabase.from("daily_summaries").select("insights, generated_at").eq("workspace_id", ws).eq("summary_date", today).maybeSingle() : Promise.resolve(null),
    supabase.from("orders").select("supplier_id, order_date, cycle_started_on, delivered_on, status").eq("workspace_id", ws).eq("status", "delivered").not("delivered_on", "is", null).limit(2000),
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
  const avgCycle = delivered.length ? Math.round(delivered.reduce((n, o) => n + cycle(o), 0) / delivered.length) : null;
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
    .map((o) => ({ o, r: readyInfo(o.status, o.production_ends_on, today) }))
    .filter((x) => x.r && (x.r.state === "soon" || x.r.state === "overdue"))
    .sort((a, b) => a.r!.end.localeCompare(b.r!.end));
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
    insights.push(delivered.length ? `${delivered.length} order${delivered.length === 1 ? " has" : "s have"} been delivered, averaging ${avgCycle} days from order to delivery.` : "No orders have been delivered yet, so there is no average cycle time.");
  }

  const hour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: workspace.timezone })) % 24;
  const period = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  // Arriving soon: everything that has shipped and not yet been delivered, counted in products (decision 190)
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
  const wantImages = [...new Set([...reorderIds, ...shippedLines.map((l) => l.product_id)])].slice(0, 400);
  const images = await productImageUrls(supabase, ws, wantImages.map((id) => ({ id, primary_image_file_id: fileOf.get(id) ?? null })));
  // Estimated arrival of each shipped order: the "Typical end" the Orders Gantt draws (start of the cycle plus the supplier's typical cycle).
  const typical = typicalCycles((historyRes.data ?? []) as CycleSource[]);
  const arrivalOf = new Map<string, string | null>(shipped.map((o): [string, string | null] => [o.id, orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? typical.workspace).projectedEnd]));
  const timelineOf = new Map<string, OrderTimeline>(open.map((o): [string, OrderTimeline] => [o.id, orderTimeline(o.status, orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? typical.workspace), o.delivered_on)]));
  const orderById = new Map<string, (typeof shipped)[number]>(shipped.map((o): [string, (typeof shipped)[number]] => [o.id, o]));
  const arrivalLines = shippedLines.filter((l) => orderById.has(l.order_id)).sort((a, b) => (arrivalOf.get(a.order_id) ?? "9999").localeCompare(arrivalOf.get(b.order_id) ?? "9999") || (productName.get(a.product_id) ?? "").localeCompare(productName.get(b.product_id) ?? ""));
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const tiles: BoardTile[] = [
    { id: "open", label: "Open orders", value: open.length, sub: "pending, in production or shipped", tone: "info", panel: "home-open" },
    { id: "reorder", label: "Reorder soon", value: needs.length, sub: `products down to their last carton or out${onOrderNow.length ? ` · +${onOrderNow.length} on order${lateCount ? ` (${lateCount} late)` : ""}` : ""}${snoozedNow.length ? ` · ${snoozedNow.length} snoozed` : ""}`, tone: needs.length ? "alert" : "warn", panel: "home-reorder" },
    { id: "finishing", label: "Finishing soon", value: soon.length, sub: `within ${SOON_DAYS} business days of the ready date`, tone: "warn", panel: "home-finishing" },
    { id: "arriving", label: "Arriving soon", value: arrivingProducts.size, sub: shipped.length ? `${plural(shipped.length, "shipped order")}, not yet delivered` : "nothing has shipped", tone: "info", panel: "home-arriving" },
    { id: "freight", label: "Freight to record", value: noFreight.length, sub: "active orders without freight", tone: "warn", panel: "home-freight" },
    { id: "cycle", label: "Average cycle time", value: avgCycle === null ? "—" : `${avgCycle} day${avgCycle === 1 ? "" : "s"}`, sub: delivered.length ? `${delivered.length} delivered (running orders excluded)` : "no deliveries yet", tone: "good", panel: "home-cycle" },
    { id: "owed", label: "Still owed", value: fmt(owed), sub: "across active orders", tone: "warn", panel: "home-owed" },
    { id: "due30", label: "Due in 30 days", value: fmt(R.sum30), sub: "projected product balances", tone: "info", panel: "home-due30" },
  ];

  // A card for a plain list of orders: each row is the order, its supplier and a line of detail, with a figure at the right.
  const LIMIT = 10;
  const orderList = (rows: { o: { id: string; order_number: string; supplier_name: string; status: "pending" | "in_production" | "shipped" | "delivered" | "canceled" }; detail: ReactNode; right?: ReactNode; action?: ReactNode }[], empty: string) => rows.length ? (
    <>
      <RowCardList>
        {rows.slice(0, LIMIT).map(({ o, detail, right, action }) => (
          <RowCard key={o.id} href={`/orders/${o.id}`} leading={<Avatar name={o.supplier_name} />} mono lead={o.order_number} badge={<StatusChip status={o.status} />} meta={<>{o.supplier_name} · {detail}</>} figure={right} action={action} />
        ))}
      </RowCardList>
      {rows.length > LIMIT && <p className="muted small" style={{ marginTop: 8 }}>and {rows.length - LIMIT} more. <Link href="/orders">Open Orders</Link></p>}
    </>
  ) : <p className="muted">{empty}</p>;
  // The balance on an order row: what is still owed, of the total, with a paid-so-far line (decision 254, shared by Open orders and Still owed)
  const balanceFigure = (o: { totals: { grand: number; net: number } }) => o.totals.grand > 0 ? (o.totals.net > 0 ? <OrderFigure big={fmt(o.totals.net)} label={o.totals.net < o.totals.grand ? `owed of ${fmt(o.totals.grand)}` : "still owed"} pct={Math.round(((o.totals.grand - o.totals.net) / o.totals.grand) * 100)} /> : <OrderFigure big={fmt(o.totals.grand)} label="paid in full" tone="good" pct={100} />) : undefined;
  const pin = (id: string, extra?: ReactNode) => <span className="cc-actions">{extra}<PanelActions id={id} /></span>;
  const orderOf = new Map(orders.map((o) => [o.id, o]));
  const recent = delivered.slice().sort((a, b) => (b.delivered_on ?? "").localeCompare(a.delivered_on ?? ""));

  const panels: BoardCard[] = [
    { id: "home-open", label: "Open orders", node: (
      <CollapsibleCard id="home-open" heading="Open orders" hint={plural(open.length, "order")} aside={pin("home-open", <Link href="/orders">Orders</Link>)}>
        {orderList(open.map((o) => ({ o, detail: <>ordered {fmtDate(o.order_date)}</>, right: balanceFigure(o) })), "Nothing in the pipeline.")}
      </CollapsibleCard>
    ) },
    { id: "home-reorder", label: "Reorder soon", node: (
      <CollapsibleCard id="home-reorder" heading="Reorder soon" aside={pin("home-reorder", <Link href="/inventory">Inventory</Link>)} hint={[plural(needs.length, "product"), onOrderNow.length ? `${onOrderNow.length} on order` : "", snoozedNow.length ? `${snoozedNow.length} snoozed` : ""].filter(Boolean).join(" · ")}>
        {needs.length ? (
          <RowCardList>
            {needs.map((l) => {
              const name = productName.get(l.product_id) ?? "A product";
              const pend = oo.pending.get(l.product_id);
              return (
                <RowCard key={l.product_id} leading={images.get(l.product_id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(l.product_id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} />} lead={name}
                  meta={pend ? <>In a Pending order, not started yet: <Link className="mono" href={`/orders/${pend.order_id}`}>{pend.number}</Link></> : undefined}
                  figure={<Chip tone={l.cartons_on_hand <= 0 ? "bad" : "warn"}>{l.cartons_on_hand <= 0 ? "Out of stock" : "1 carton left"}</Chip>}
                  action={pend ? <Button href={`/orders/${pend.order_id}`}>View Order</Button> : <Button href={`/orders/new?product=${l.product_id}`}>New Order</Button>}
                  slot={<SnoozeButton productId={l.product_id} cartons={l.cartons_on_hand} />} swipe={{ productId: l.product_id, cartons: l.cartons_on_hand, name }} />
              );
            })}
          </RowCardList>
        ) : <p className="muted">{onOrderNow.length ? "Nothing needs a new order. What is low is already on order." : snoozedNow.length ? "Nothing needs reordering right now. The rest is snoozed." : "Nothing needs reordering."}</p>}
        {onOrderNow.length > 0 && (
          <>
            <p className="small" style={{ margin: "16px 0 8px", fontWeight: 600 }}>On order ({onOrderNow.length}) <span className="muted" style={{ fontWeight: 400 }}>still low, waiting for the order to arrive{lateCount ? `. ${lateCount} ${lateCount === 1 ? "is" : "are"} late: follow up with the supplier` : ""}</span></p>
            <RowCardList>
              {onOrderNow.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const o = oo.covered.get(l.product_id)!;
                return (
                  <RowCard key={l.product_id} leading={images.get(l.product_id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(l.product_id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} />} lead={name}
                    meta={<><Link className="mono" href={`/orders/${o.order_id}`}>{o.number}</Link> · {onOrderNote(o, fmtDate)}</>}
                    figure={<Chip tone={l.cartons_on_hand <= 0 || o.late ? "bad" : "info"}>{l.cartons_on_hand <= 0 ? (o.late ? "Out of stock · late" : "Out of stock · on order") : o.status === "shipped" ? "Arriving" : o.late ? "Late" : "On order"}</Chip>}
                    action={<Button href={`/orders/${o.order_id}`}>View Order</Button>} />
                );
              })}
            </RowCardList>
          </>
        )}
        {snoozedNow.length > 0 && (
          <details className="snzgroup">
            <summary><span><b>Snoozed ({snoozedNow.length})</b> <span className="muted">hidden from the list until the date, or until the product runs out</span></span></summary>
            <RowCardList>
              {snoozedNow.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const z = snoozes.get(l.product_id)!;
                return (
                  <RowCard key={l.product_id} leading={images.get(l.product_id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(l.product_id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} />} lead={name}
                    meta={<>Snoozed until {fmtDate(z.until)}{z.by ? ` by ${z.by}` : ""}</>}
                    figure={<Chip tone={l.cartons_on_hand <= 0 ? "bad" : "warn"}>{l.cartons_on_hand <= 0 ? "Out of stock" : "1 carton left"}</Chip>}
                    action={<SnoozeButton productId={l.product_id} cartons={l.cartons_on_hand} snoozed />} />
                );
              })}
            </RowCardList>
          </details>
        )}
      </CollapsibleCard>
    ) },
    { id: "home-finishing", label: "Finishing soon", node: (
      <CollapsibleCard id="home-finishing" heading="Finishing soon" hint={plural(soon.length, "order")} aside={pin("home-finishing", <Link href="/orders">Orders</Link>)}>
        {soon.length ? (
          <RowCardList>
            {soon.map(({ o, r }) => (
              <RowCard key={o.id} href={`/orders/${o.id}`} leading={<Avatar name={o.supplier_name} />} mono lead={o.order_number} badge={<StatusChip status={o.status} />} meta={<>{o.supplier_name} · {readyText(r!)}</>}
                figure={r!.state === "overdue" ? <OrderFigure tone="bad" big={`${plural(r!.late, "day")} over`} label={`was ${fmtDate(r!.end)}`} pct={100} /> : <OrderFigure big={r!.left === 0 ? "Today" : plural(r!.left, "day")} label={`ready ${fmtDate(r!.end)}`} pct={timelineOf.get(o.id)?.pct} />} />
            ))}
          </RowCardList>
        ) : <p className="muted">Nothing finishing in the next {SOON_DAYS} business days.</p>}
      </CollapsibleCard>
    ) },
    { id: "home-arriving", label: "Arriving soon", node: (
      <ArrivingCard hint={plural(arrivingProducts.size, "product")} aside={pin("home-arriving", <Link href="/orders">Orders</Link>)}
          orders={orderList(shipped.map((o) => {
            const a = arriving.get(o.id) ?? { products: 0, units: 0 };
            const tl = timelineOf.get(o.id);
            const n = tl?.date ? daysBetween(today, tl.date) : null;
            const figure = tl?.date && n !== null ? <OrderFigure tone={n < 0 || tl.tone === "over" ? "bad" : undefined} big={n < 0 ? `${plural(-n, "day")} late` : n === 0 ? "Today" : plural(n, "day")} label={`est. ${fmtDate(tl.date)}`} pct={tl.pct} /> : undefined;
            return { o, detail: <>{plural(a.products, "product")}, {plural(a.units, "piece")}{o.tracking_url ? <> · <a href={o.tracking_url} target="_blank" rel="noopener noreferrer">Track</a></> : ""}</>, right: figure };
          }), "Nothing has shipped yet.")}
          products={arrivalLines.length ? (
            <RowCardList>
              {arrivalLines.map((l) => {
                const name = productName.get(l.product_id) ?? "A product";
                const o = orderById.get(l.order_id)!;
                return (
                  <RowCard key={`${l.order_id}:${l.product_id}`} leading={images.get(l.product_id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(l.product_id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={name} />} lead={name}
                    meta={<>{plural(l.quantity, "piece")} on its way{timelineOf.get(l.order_id)?.date ? ` · est. ${fmtDate(timelineOf.get(l.order_id)!.date!)}` : ""}</>}
                    figure={<Chip tone={timelineOf.get(l.order_id)?.tone === "over" ? "bad" : "info"}>{timelineOf.get(l.order_id)?.tone === "over" ? "Late" : "Arriving"}</Chip>}
                    action={<Button href={`/orders/${o.id}`}>View Order</Button>} />
                );
              })}
            </RowCardList>
          ) : <p className="muted">Nothing has shipped yet.</p>}
      />
    ) },
    { id: "home-freight", label: "Freight to record", node: (
      <CollapsibleCard id="home-freight" heading="Freight to record" hint={plural(noFreight.length, "order")} aside={pin("home-freight", <Link href="/orders">Orders</Link>)}>
        {orderList(noFreight.map((o) => ({ o, detail: <>{o.totals.grand > 0 ? `total so far ${fmt(o.totals.grand)}` : "no total yet"}</>, right: undefined, action: <Button href={`/orders/${o.id}`}>Add freight</Button> })), "Freight is recorded on every active order.")}
      </CollapsibleCard>
    ) },
    { id: "home-cycle", label: "Average cycle time", node: (
      <CollapsibleCard id="home-cycle" heading="Average cycle time" hint={avgCycle === null ? undefined : `${avgCycle} day${avgCycle === 1 ? "" : "s"}`} aside={pin("home-cycle", <Link href="/orders">Orders</Link>)}>
        {orderList(recent.map((o) => ({ o, detail: <>delivered {fmtDate(o.delivered_on!)}</>, right: <OrderFigure big={plural(cycle(o), "day")} label={avgCycle === null || cycle(o) === avgCycle ? "on the average" : `${plural(Math.abs(cycle(o) - avgCycle), "day")} ${cycle(o) < avgCycle ? "under" : "over"} avg`} pct={Math.round((cycle(o) / Math.max(1, ...recent.map(cycle))) * 100)} /> })), "No deliveries yet, so there is no average.")}
      </CollapsibleCard>
    ) },
    { id: "home-owed", label: "Still owed", node: (
      <CollapsibleCard id="home-owed" heading="Still owed" hint={fmt(owed)} aside={pin("home-owed", <Link href="/finances">Finances</Link>)}>
        {orderList(owing.map((o) => ({ o, detail: <>ordered {fmtDate(o.order_date)}</>, right: balanceFigure(o) })), "Every active order is paid in full.")}
      </CollapsibleCard>
    ) },
    { id: "home-due30", label: "Due in 30 days", node: (
      <CollapsibleCard id="home-due30" heading="Due in 30 days" hint={fmt(R.sum30)} aside={pin("home-due30", <Link href="/finances">Finances</Link>)}>
        {R.past.length + R.n30.length ? (
          <>
            <p className="muted small" style={{ marginBottom: 8 }}>{fmt(R.sum30)} across {plural(R.n30.length, "order")}{R.past.length ? ` · ${fmt(R.sumPast)} already past due` : ""}</p>
            <RowCardList>
              {[...R.past, ...R.n30].map((d) => {
                const o = orderOf.get(d.order_id);
                const pct = o && o.totals.grand > 0 ? Math.round(((o.totals.grand - o.totals.net) / o.totals.grand) * 100) : undefined;
                return (
                  <RowCard key={d.order_id} href={`/orders/${d.order_id}`} leading={<Avatar name={o?.supplier_name ?? d.order_number} />} mono lead={d.order_number} badge={o ? <StatusChip status={o.status} /> : undefined} meta={o ? <>{o.supplier_name} · ordered {fmtDate(o.order_date)}</> : undefined}
                    figure={<OrderFigure tone={d.due_on < today ? "bad" : undefined} big={fmt(d.due)} label={`${d.due_on < today ? "was due" : "due"} ${fmtDate(d.due_on)}`} pct={pct} />} />
                );
              })}
            </RowCardList>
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
        <Link className="btn primary hide-m" href="/orders/new">New order</Link>
      </div>
      <HomeBoard tiles={tiles} panels={panels} fixed={fixed} />
    </>
  );
}

export default timedPage("home", HomePage);
