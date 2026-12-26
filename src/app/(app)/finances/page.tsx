import { SortTh } from "@/components/SortTh";
import { parseSort, sortHref, sortParams } from "@/lib/sort";
import Link from "next/link";
import { Chip } from "@/components/Chip";
import { requireWorkspace } from "@/lib/workspace";
import { BarChart } from "@/components/BarChart";
import { SoonDrawer } from "@/components/SoonDrawer";
import { Pagination } from "@/components/Pagination";
import { chunk, pagingHref, parsePaging } from "@/lib/paging";
import { redirect } from "next/navigation";
import { fmtDate, money } from "@/lib/format";
import { SOON_DAYS, forecastBuckets, historyBuckets, isoAdd, readyInfo, readyText, rollup, todayIn, type Paid, type Projected } from "@/lib/forecast";
import { timedPage } from "@/lib/timingPage";
import { DataTable } from "@/components/DataTable";
import { StatTile, StatTiles } from "@/components/StatTile";
import { WorkingCapitalTab } from "./WorkingCapital";
import { SalesTab } from "./SalesTab";
import { featureOn } from "@/lib/features";

export const dynamic = "force-dynamic";

type Search = { tab?: string; f?: string; range?: string; group?: string; page?: string; pp?: string; sort?: string; dir?: string };
const FORECAST_RANGES: [string, string][] = [["30", "30 days"], ["60", "60 days"], ["90", "90 days"], ["180", "6 months"], ["all", "All upcoming"]];
const HISTORY_RANGES: [string, string][] = [["30", "30 days"], ["60", "60 days"], ["90", "90 days"], ["180", "6 months"], ["365", "12 months"], ["ytd", "Year to date"], ["all", "All time"]];
const PAY_TYPE: Record<string, string> = { deposit: "Deposit", balance: "Balance", shipping: "Shipping/Freight" };
const METHOD: Record<string, string> = { express: "Express", ocean_freight: "Ocean freight" };

async function FinancesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const [etsyOn, shopifyOn] = await Promise.all([featureOn("sales"), featureOn("shopify_sales")]);
  const salesOn = etsyOn || shopifyOn;
  const tab = sp.tab === "history" ? "history" : sp.tab === "payments" ? "payments" : sp.tab === "capital" ? "capital" : sp.tab === "sales" && salesOn ? "sales" : "projection";
  const group = sp.group === "month" ? "month" : "week";
  const { supabase, workspace } = await requireWorkspace();
  const cur = workspace.currency;
  const today = todayIn(workspace.timezone);
  const fmt = (n: number) => money(n, cur);
  const href = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const next = { tab: sp.tab, f: sp.f, range: sp.range, group: sp.group, ...over };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/finances?${s}` : "/finances";
  };

  const head = (
    <>
      <div className="pagehead"><div><h1>Finances</h1><p className="muted">{tab === "sales" ? "What your listings sell, and which product each one is" : "Forecast what you owe and when it is due"}</p></div></div>
      <div className="chips scroll" role="group" aria-label="Finances view">
        <Link href="/finances" className={`chip${tab === "projection" ? " on" : ""}`}>Projection</Link>
        <Link href="/finances?tab=history" className={`chip${tab === "history" ? " on" : ""}`}>History</Link>
        <Link href="/finances?tab=payments" className={`chip${tab === "payments" ? " on" : ""}`}>Payments</Link>
        <Link href="/finances?tab=capital" className={`chip${tab === "capital" ? " on" : ""}`}>Working capital</Link>
        {salesOn && <Link href="/finances?tab=sales" className={`chip${tab === "sales" ? " on" : ""}`}>Sales</Link>}
      </div>
    </>
  );
  const groupSeg = (
    <div className="seg" role="group" aria-label="Group by">
      <Link href={href({ group: undefined })} className={group === "week" ? "on" : undefined}>By week</Link>
      <Link href={href({ group: "month" })} className={group === "month" ? "on" : undefined}>By month</Link>
    </div>
  );
  const rangeSeg = (ranges: [string, string][], active: string) => (
    <div className="seg" role="group" aria-label="Period">
      {ranges.map(([k, v]) => <Link key={k} href={href({ range: k })} className={active === k ? "on" : undefined}>{v}</Link>)}
    </div>
  );

  if (tab === "sales") return <>{head}<SalesTab etsy={etsyOn} shopify={shopifyOn} /></>;

  // Payments tab: every recorded payment, newest first. A list screen (decision 128): the header stays put, only the rows scroll.
  if (tab === "payments") {
    const { page: pageNo, pageSize, offset } = parsePaging(sp);
    const sort = parseSort(sp, ["date", "order", "supplier", "type", "confirmation", "amount"]);
    const PAY_SORT: Record<string, string> = { date: "payment_date", order: "order_number", supplier: "supplier_name", type: "type", confirmation: "confirmation_number", amount: "amount" };
    const th = (label: string, col: string, className?: string) => <SortTh label={label} col={col} sel={sort} className={className} href={sortHref("/finances", { tab: "payments" }, sort, col, pageSize)} />;
    // A sorted list reads the payments_list view (it carries the order number and supplier name); the normal order reads the table.
    const [payRes, supRes] = await Promise.all([
      supabase.from(sort ? "payments_list" : "payments").select("id, order_id, type, amount, payment_date, confirmation_number, freight_method, voided_at", { count: "exact" }).eq("workspace_id", workspace.id)
        .order(sort ? PAY_SORT[sort.key] : "payment_date", { ascending: sort ? sort.dir === "asc" : false, nullsFirst: false }).order("payment_date", { ascending: false }).order("created_at", { ascending: false }).range(offset, offset + pageSize - 1),
      supabase.from("suppliers").select("id, name").eq("workspace_id", workspace.id),
    ]);
    if (payRes.error) throw new Error(`Could not load payments: ${payRes.error.message}`);
    type PayRow = { id: string; order_id: string; type: string; amount: number | string; payment_date: string; confirmation_number: string | null; freight_method: string | null; voided_at: string | null };
    const rowsP = (payRes.data ?? []) as PayRow[];
    const totalP = payRes.count ?? rowsP.length;
    if (rowsP.length === 0 && pageNo > 1) redirect(pagingHref("/finances", { tab: "payments", ...sortParams(sort) }, 1, pageSize));
    const supName = new Map<string, string>(((supRes.data ?? []) as { id: string; name: string }[]).map((x): [string, string] => [x.id, x.name]));
    const ids = [...new Set(rowsP.map((r) => r.order_id))];
    const ordRes = await Promise.all(chunk(ids, 50).map((c) => supabase.from("orders").select("id, order_number, supplier_id").eq("workspace_id", workspace.id).in("id", c)));
    const ordBy = new Map<string, { id: string; order_number: string; supplier_id: string }>(ordRes.flatMap((r) => (r.data ?? []) as { id: string; order_number: string; supplier_id: string }[]).map((o): [string, { id: string; order_number: string; supplier_id: string }] => [o.id, o]));
    return (
      <div className="listpage">
        {head}
        {rowsP.length === 0 ? <div className="empty">No payments recorded yet.</div> : (
          <DataTable kind="page">
              <thead><tr>{th("Date", "date")}{th("Order", "order")}{th("Supplier", "supplier")}{th("Type", "type")}{th("Confirmation", "confirmation")}{th("Amount", "amount", "num")}</tr></thead>
              <tbody>
                {rowsP.map((p) => {
                  const o = ordBy.get(p.order_id);
                  return (
                    <tr key={p.id} className={p.voided_at ? "void" : undefined}>
                      <td>{fmtDate(p.payment_date)}</td>
                      <td>{o ? <Link className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link> : "—"}</td>
                      <td>{o ? supName.get(o.supplier_id) ?? "—" : "—"}</td>
                      <td>{PAY_TYPE[p.type] ?? p.type}{p.freight_method ? ` · ${METHOD[p.freight_method] ?? p.freight_method}` : ""}{p.voided_at ? " (voided)" : ""}</td>
                      <td>{p.confirmation_number ?? "—"}</td>
                      <td className="num">{fmt(Number(p.amount))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
        )}
        {rowsP.length > 0 && <Pagination base="/finances" params={{ tab: "payments", ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={totalP} noun="payments" />}
      </div>
    );
  }

  if (tab === "capital") return <>{head}<WorkingCapitalTab supabase={supabase} workspace={workspace} /></>;

  const [suppliersRes, ordersRes] = await Promise.all([
    supabase.from("suppliers").select("id, name").eq("workspace_id", workspace.id),
    supabase.from("orders").select("id, order_number, supplier_id, order_date, production_days, status, production_ends_on, production_done_on").eq("workspace_id", workspace.id).limit(500),
  ]);
  const suppliers = new Map<string, string>(((suppliersRes.data ?? []) as { id: string; name: string }[]).map((s): [string, string] => [s.id, s.name]));
  type OrderRow = { id: string; order_number: string; supplier_id: string; order_date: string; production_days: number | null; status: string; production_ends_on: string | null; production_done_on: string | null };
  const orders = (ordersRes.data ?? []) as OrderRow[];
  const orderById = new Map<string, OrderRow>(orders.map((o): [string, OrderRow] => [o.id, o]));

  if (tab === "projection") {
    const { data, error } = await supabase.from("projected_payments").select("order_id, order_number, supplier_id, due_on, balance_due").eq("workspace_id", workspace.id);
    if (error) throw new Error(`Could not load the forecast: ${error.message}`);
    const R = rollup((data ?? []) as Projected[], today);
    const soon = orders
      .map((o) => ({ o, r: readyInfo(o.status, o.production_ends_on, today, o.production_done_on) }))
      .filter((x) => x.r && (x.r.state === "soon" || x.r.state === "overdue" || x.r.state === "ready"))
      .sort((a, b) => (a.r!.end).localeCompare(b.r!.end));
    const f = ["next", "past", "later", "all"].includes(sp.f ?? "") ? (sp.f as string) : "next";
    const rows = f === "past" ? R.past : f === "later" ? R.later : f === "all" ? R.list : R.n30;
    const rowTotal = rows.reduce((n, x) => n + Math.round(x.due * 100), 0) / 100;
    const maxDays = Math.max(30, ...R.list.filter((x) => x.due_on >= today).map((x) => x.days));
    const range = FORECAST_RANGES.some(([k]) => k === sp.range) ? (sp.range as string) : "90";
    const span = range === "all" ? maxDays : Number(range);
    const chart = forecastBuckets(R.list, today, span, group, fmt);
    const filters: [string, string, number][] = [["next", "Next 30 days", R.n30.length], ["past", "Past due", R.past.length], ["later", "After 30 days", R.later.length], ["all", "All", R.list.length]];
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    return (
      <>
        {head}
        <StatTiles label="Finances summary">
          <StatTile label="Due in next 30 days" value={fmt(R.sum30)} sub={`${plural(R.n30.length, "order")}, through ${fmtDate(isoAdd(today, 30))}`} />
          <StatTile label="Past due" value={fmt(R.sumPast)} sub={R.past.length ? `${plural(R.past.length, "order")} past the estimated ship date` : "nothing past due"} tone={R.past.length ? "alert" : undefined} />
          <SoonDrawer items={soon.map(({ o, r }) => ({ id: o.id, number: o.order_number, supplier: suppliers.get(o.supplier_id) ?? "—", line: `${fmtDate(r!.end)} · ${readyText(r!)}` }))} days={SOON_DAYS} sub={`shipping within ${SOON_DAYS} business days`} />
          <StatTile label="Due after 30 days" value={fmt(R.sumLater)} sub={plural(R.later.length, "order")} />
        </StatTiles>

        <section className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Coming due</h3>{groupSeg}</div>
          <div style={{ marginBottom: 12 }}>{rangeSeg(FORECAST_RANGES, range)}</div>
          {chart.shown > 0 ? (
            <>
              <BarChart buckets={chart.buckets} label="Projected balances coming due" currency={cur} />
              <p className="small muted">{fmt(chart.buckets.reduce((n, b) => n + b.value, 0))} across {plural(chart.shown, "order")}{chart.outsideCount ? ` · ${plural(chart.outsideCount, "later order")} (${fmt(chart.outsideSum)}) not shown` : ""}</p>
            </>
          ) : <div className="empty">No balances come due in this period.</div>}
          <p className="muted small">Each bar is the unpaid product balance projected to come due in that {group}, at the end of each order&apos;s production. Past-due balances come first, in red. Freight is excluded.</p>
        </section>

        <section className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Upcoming payments</h3><span className="muted small">Projected balance due at the end of production</span></div>
          <div className="chips scroll" role="group" aria-label="Range">
            {filters.map(([k, l, n]) => <Link key={k} href={href({ f: k === "next" ? undefined : k })} className={`chip${f === k ? " on" : ""}`}>{l} <small>{n}</small></Link>)}
          </div>
          {rows.length ? (
            <DataTable>
                <thead><tr><th>Due</th><th>Order</th><th>Supplier</th><th>Production</th><th>When</th><th className="num">Balance</th></tr></thead>
                <tbody>
                  {rows.map((x) => {
                    const o = orderById.get(x.order_id);
                    const when = x.due_on < today ? `Past due by ${-x.days} day${x.days === -1 ? "" : "s"}` : x.days === 0 ? "Due today" : `Due in ${x.days} day${x.days === 1 ? "" : "s"}`;
                    return (
                      <tr key={x.order_id}>
                        <td>{fmtDate(x.due_on)}</td>
                        <td><Link className="mono" href={`/orders/${x.order_id}`}>{x.order_number}</Link></td>
                        <td>{suppliers.get(x.supplier_id) ?? "—"}</td>
                        <td>{o?.production_days ? `${o.production_days} business days from ${fmtDate(o.order_date)}` : "—"}</td>
                        <td>{x.due_on < today ? <Chip tone="bad">{when}</Chip> : x.days <= 7 ? <Chip tone="warn">{when}</Chip> : when}</td>
                        <td className="num"><b>{fmt(x.due)}</b></td>
                      </tr>
                    );
                  })}
                  <tr><td colSpan={5} className="num muted">Total</td><td className="num"><b>{fmt(rowTotal)}</b></td></tr>
                </tbody>
              </DataTable>
          ) : <div className="empty">{R.list.length ? "Nothing in this range." : "No outstanding product balances, so there is nothing to forecast."}</div>}
          <p className="muted small">Balance is the product subtotal minus deposits and balance payments. Freight is excluded. Due date is the day the order was ready to ship. Until then it is the estimated ship date (order start plus production business days), or today once that has passed.</p>
        </section>

        <section className="card">
          <div className="cardhead"><h3>Completing soon</h3><span className="muted small">Ready to ship, ending production within {SOON_DAYS} business days, or overdue</span></div>
          {soon.length ? (
            <ul className="plain">
              {soon.map(({ o, r }) => (
                <li key={o.id}><span><Link className="mono" href={`/orders/${o.id}`}>{o.order_number}</Link> · {suppliers.get(o.supplier_id) ?? "—"}</span><span className="muted small">{fmtDate(r!.end)} · {readyText(r!)}</span></li>
              ))}
            </ul>
          ) : <p className="muted">No orders are due to finish production in the next {SOON_DAYS} business days.</p>}
        </section>
      </>
    );
  }

  // History tab
  const { data, error } = await supabase.from("payments").select("id, order_id, type, amount, payment_date, confirmation_number, freight_method, voided_at, created_at").eq("workspace_id", workspace.id).order("payment_date", { ascending: false }).order("created_at", { ascending: false }).limit(2000);
  if (error) throw new Error(`Could not load payments: ${error.message}`);
  type Pay = { id: string; order_id: string; type: string; amount: number | string; payment_date: string; confirmation_number: string | null; freight_method: string | null; voided_at: string | null };
  const pays = (data ?? []) as Pay[];
  const active = pays.filter((p) => !p.voided_at);
  const from = isoAdd(today, -30);
  const sumOf = (a: Pay[]) => a.reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0) / 100;
  const last30 = sumOf(active.filter((p) => p.payment_date >= from && p.payment_date <= today));
  const paidItems: Paid[] = active.map((p) => ({ payment_date: p.payment_date, amount: p.amount, what: `${orderById.get(p.order_id)?.order_number ?? ""} ${PAY_TYPE[p.type] ?? p.type}`.trim() }));
  const range = HISTORY_RANGES.some(([k]) => k === sp.range) ? (sp.range as string) : "90";
  const oldest = Math.max(30, ...paidItems.map((p) => Math.round((Date.parse(today) - Date.parse(p.payment_date)) / 864e5)));
  const ytd = Math.round((Date.parse(today) - Date.parse(`${today.slice(0, 4)}-01-01`)) / 864e5);
  const span = range === "all" ? oldest : range === "ytd" ? ytd : Number(range);
  const chart = historyBuckets(paidItems, today, span, group, fmt);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return (
    <>
      {head}
      <StatTiles label="Payments summary">
        <StatTile label="Paid in last 30 days" value={fmt(last30)} sub={`since ${fmtDate(from)}`} />
        <StatTile label="Paid to date" value={fmt(sumOf(active))} sub={plural(active.length, "active payment")} />
        <StatTile label="Voided" value={pays.length - active.length} sub="kept for the audit trail" />
      </StatTiles>
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Historic spend</h3>{groupSeg}</div>
        <div style={{ marginBottom: 12 }}>{rangeSeg(HISTORY_RANGES, range)}</div>
        {chart.shown > 0 ? (
          <>
            <BarChart buckets={chart.buckets} label="Historic spend" currency={cur} />
            <p className="small muted">{fmt(chart.buckets.reduce((n, b) => n + b.value, 0))} across {plural(chart.shown, "payment")}{chart.outsideCount ? ` · ${plural(chart.outsideCount, "earlier payment")} (${fmt(chart.outsideSum)}) not shown` : ""}</p>
          </>
        ) : <div className="empty">No payments were recorded in this period.{chart.outsideCount ? ` ${plural(chart.outsideCount, "earlier payment")} not shown.` : ""}</div>}
        <p className="muted small">Each bar is the money paid out in that {group}, across every order and payment type, including freight. Voided payments are left out.</p>
      </section>
      <p className="muted small">Every payment, with its order, supplier and confirmation number, is on the <Link href="/finances?tab=payments">Payments</Link> tab.</p>
    </>
  );
}

export default timedPage("finances", FinancesPage);
