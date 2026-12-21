import Link from "next/link";
import { Chip } from "@/components/Chip";
import type { ReactNode } from "react";
import { requireWorkspace } from "@/lib/workspace";
import { loadOrders } from "@/lib/orderData";
import { STATUS_LABEL, fmtDate, money } from "@/lib/format";
import { SOON_DAYS, daysBetween, readyInfo, readyText, rollup, todayIn, type Projected } from "@/lib/forecast";
import { timedPage } from "@/lib/timingPage";
import { TodoList } from "@/components/TodoList";
import { AiSummary } from "@/components/AiSummary";
import { CollapsibleCard } from "@/components/CollapsibleCard";
import { ReorderStack } from "@/components/Reorder";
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
  const [orders, projRes, levelsRes, receiptsRes, productsRes, tasksRes, summaryRes] = await Promise.all([
    loadOrders(supabase, ws),
    supabase.from("projected_payments").select("order_id, order_number, supplier_id, due_on, balance_due").eq("workspace_id", ws),
    supabase.from("inventory_levels").select("product_id, cartons_on_hand, stock_status").eq("workspace_id", ws),
    supabase.from("inventory_receipt_summaries").select("order_id").eq("workspace_id", ws),
    supabase.from("products").select("id, name").eq("workspace_id", ws).limit(2000),
    supabase.from("tasks").select("id, title, due_on, status, completed_at, created_at, sort_order").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(500),
    aiOn ? supabase.from("daily_summaries").select("insights, generated_at").eq("workspace_id", ws).eq("summary_date", today).maybeSingle() : Promise.resolve(null),
  ]);
  const todaySummary = summaryRes && !summaryRes.error && summaryRes.data ? { insights: summaryRes.data.insights as Insight[], generatedAt: summaryRes.data.generated_at as string } : null;
  const tasks = (tasksRes.error ? null : (tasksRes.data ?? [])) as TaskRow[] | null; // null while the tasks table has not been added to this database yet
  const R = rollup((projRes.data ?? []) as Projected[], today);
  const levels = (levelsRes.error ? [] : (levelsRes.data ?? [])) as Level[];
  const received = new Set(((receiptsRes.data ?? []) as { order_id: string }[]).map((r) => r.order_id));
  const productName = new Map<string, string>(((productsRes.data ?? []) as { id: string; name: string }[]).map((p): [string, string] => [p.id, p.name]));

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
    if (reorder.length) insights.push(<>Reorder soon: {reorder.flatMap((l, i) => [i ? ", " : "", <Link key={l.product_id} href="/inventory">{productName.get(l.product_id) ?? "A product"}</Link>, ` (${l.cartons_on_hand <= 0 ? "out of stock" : "1 carton left"})`])}.</>);
    const cartons = levels.reduce((n, l) => n + l.cartons_on_hand, 0);
    const stocked = levels.filter((l) => l.cartons_on_hand > 0).length;
    if (levels.some((l) => l.stock_status !== "none")) insights.push(`${cartons} carton${cartons === 1 ? "" : "s"} on hand across ${stocked} product${stocked === 1 ? "" : "s"}.`);
    const unreceived = orders.filter((o) => o.status === "delivered" && !received.has(o.id));
    if (unreceived.length) insights.push(<>{links(unreceived)} {unreceived.length === 1 ? "is" : "are"} delivered but not yet received into inventory.</>);
    insights.push(delivered.length ? `${delivered.length} order${delivered.length === 1 ? " has" : "s have"} been delivered, averaging ${avgCycle} days from order to delivery.` : "No orders have been delivered yet, so there is no average cycle time.");
  }

  const hour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: workspace.timezone })) % 24;
  const greeting = hour < 5 ? "Burning the midnight oil" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const tiles: [string, string | number, string, string][] = [
    ["Open orders", open.length, "pending, in production or shipped", "info"],
    ["Still owed", fmt(owed), "across active orders", "warn"],
    ["Average cycle time", avgCycle === null ? "—" : `${avgCycle} day${avgCycle === 1 ? "" : "s"}`, delivered.length ? `${delivered.length} delivered (running orders excluded)` : "no deliveries yet", "good"],
    ["Freight to record", noFreight.length, "active orders without freight", "violet"],
    ["Reorder soon", reorder.length, "products down to their last carton or out", "warn"],
    ["Finishing soon", soon.length, `within ${SOON_DAYS} business days of the ready date`, "warn"],
    ["Due in 30 days", fmt(R.sum30), "projected product balances", "info"],
  ];

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Home</h1>
          <p className="muted">{greeting}. {open.length ? `${open.length} order${open.length === 1 ? " is" : "s are"} still on the move.` : "Nothing in the pipeline. Enjoy the quiet."}</p>
        </div>
        <Link className="btn primary hide-m" href="/orders/new">New order</Link>
      </div>
      <div className="statrow" role="group" aria-label="Order summary">
        {tiles.map(([label, value, sub, tone]) => (
          <div key={label} className={`stat t-${tone}`}><span>{label}</span><b>{value}</b><small>{sub}</small></div>
        ))}
      </div>

      <ReorderStack storageKey="fs:home-cards" cards={[
        { id: "home-coming-up", label: "Coming up", node: (
          <CollapsibleCard id="home-coming-up" heading="Coming up" aside={<Link href="/finances">Open Finances</Link>}>
            <div className="cols">
              <div>
                <div className="small muted" style={{ fontWeight: 600, marginBottom: 6 }}>Scheduled to complete soon</div>
                {soon.length ? (
                  <ul className="plain">
                    {soon.map(({ o, r }) => (
                      <li key={o.id}>
                        <span>{link(o)} {r!.state === "overdue" ? <Chip tone="bad">Past ready date</Chip> : <Chip tone="warn">{readyText(r!)}</Chip>}<br /><span className="muted small">{o.supplier_name} · ready {fmtDate(r!.end)}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted">Nothing finishing in the next {SOON_DAYS} business days.</p>}
              </div>
              <div>
                <div className="small muted" style={{ fontWeight: 600, marginBottom: 6 }}>Balances due in the next 30 days</div>
                <div className="bigno" style={{ fontSize: 26, fontWeight: 600 }}>{fmt(R.sum30)}</div>
                <div className="muted small">{R.n30.length} order{R.n30.length === 1 ? "" : "s"}{R.past.length ? ` · ${fmt(R.sumPast)} already past due` : ""}</div>
                {R.n30[0] && <div className="small" style={{ marginTop: 8 }}>Next: <Link className="mono" href={`/orders/${R.n30[0].order_id}`}>{R.n30[0].order_number}</Link> on {fmtDate(R.n30[0].due_on)}, {fmt(R.n30[0].due)}</div>}
              </div>
            </div>
          </CollapsibleCard>
        ) },
        ...(reorder.length > 0 ? [{ id: "home-reorder", label: "Reorder soon", node: (
            <CollapsibleCard id="home-reorder" heading="Reorder soon" className="tone-sand" aside={<Link href="/inventory">Open Inventory</Link>} hint={`${reorder.length} product${reorder.length === 1 ? "" : "s"}`}>
              <ul className="plain">
                {reorder.map((l) => (
                  <li key={l.product_id}><span>{productName.get(l.product_id) ?? "A product"}</span><Chip tone={l.cartons_on_hand <= 0 ? "bad" : "warn"}>{l.cartons_on_hand <= 0 ? "Out of stock" : "1 carton left"}</Chip></li>
                ))}
              </ul>
            </CollapsibleCard>
        ) }] : []),
        { id: "home-summary", label: "Daily summary", node: (
          <CollapsibleCard id="home-summary" heading="Daily summary" className="ai-panel" asideOpenOnly aside={<span className="muted small">{aiOn ? "Written by AI once a day from your live data" : "Worked out from your orders each time you open Home"}</span>}>
            <AiSummary initial={todaySummary} enabled={aiOn && !(summaryRes && summaryRes.error)} tasksReady={!!tasks}
              fallback={insights} />
          </CollapsibleCard>
        ) },
        ...(tasks ? [{ id: "home-todo", label: "To-do", node: <TodoList tasks={tasks} today={today} /> }] : []),
      ]} />
    </>
  );
}

export default timedPage("home", HomePage);
