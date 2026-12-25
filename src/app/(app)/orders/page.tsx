import { SortTh } from "@/components/SortTh";
import { SortSelect } from "@/components/SortSelect";
import { parseSort, sortHref, sortParams, type SortSel } from "@/lib/sort";
import { SearchRow } from "@/components/SearchRow";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { ViewToggle } from "@/components/ViewToggle";
import { LiveSearch } from "@/components/LiveSearch";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { StatusChip } from "@/components/Chip";
import { ClampName } from "@/components/ClampName";
import { ShiftMark } from "@/components/ShiftMark";
import { OrderRowMenu } from "@/components/OrderRowMenu";
import { OrderQuickView } from "@/components/OrderQuickView";
import { FreightIcon } from "@/components/FreightIcon";
import { CompletionDate } from "@/components/CompletionDate";
import { OrderThumbStrip } from "@/components/OrderThumbStrip";
import { loadOrderThumbs } from "@/lib/orderThumbs";
import { requireWorkspace } from "@/lib/workspace";
import { addEstimateDates, loadOrdersPage, loadShippingSettings, type OrderFinance } from "@/lib/orderData";
import { PageInfo, Pagination } from "@/components/Pagination";
import { pagingHref, parsePaging } from "@/lib/paging";
import { STATUS_LABEL, fmtDate, money } from "@/lib/format";
import { cycleDays, cycleLabel, todayIn } from "@/lib/forecast";
import { arrivalShift, orderPace, transitTimes, typicalCycles, type CycleSource } from "@/lib/orderBoard";
import { daysLeft, orderTimeline, sortByEstimate } from "@/lib/orderTimeline";
import { timedPage } from "@/lib/timingPage";
import { DataTable } from "@/components/DataTable";
import { QvList, QvRow } from "@/components/QvList";
import { OrdersBoardView, OrdersGanttView } from "./OrdersBoard";
import { ArrowUpRight, Button } from "@/components/Button";

export const dynamic = "force-dynamic";

function Track({ url, number }: { url: string | null; number: string }) {
  // The secondary button with a trailing arrow; without a tracking link the same button is shown disabled, with the same arrow
  return url
    ? <Button href={url} external icon={<ArrowUpRight />} aria-label={`Track ${number} (opens in a new tab)`}>Track</Button>
    : <Button href="#" disabled icon={<ArrowUpRight />} tip="Add a tracking URL on the order page" aria-label={`Track ${number} (no tracking URL yet)`}>Track</Button>;
}

/** The paperclip on an order: its document count, or a faint one when it has none (decision 147). */
function Docs({ names, inCard = false }: { names: string[]; inCard?: boolean }) {
  const n = names.length;
  const tip = n === 0 ? "No documents attached yet" : `${n} document${n === 1 ? "" : "s"}: ${names.slice(0, 4).join(", ")}${n > 4 ? `, and ${n - 4} more` : ""}`;
  return (
    <span className={`docbadge${n === 0 ? " none" : ""}`} data-tip={tip} tabIndex={inCard ? undefined : 0} aria-label={n === 0 ? "No documents attached" : `${n} document${n === 1 ? "" : "s"} attached`}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 01-7.1-7.1l8.6-8.6a3.4 3.4 0 014.8 4.8l-8.6 8.6a1.8 1.8 0 01-2.5-2.5l7.9-7.9" /></svg>
      {n > 0 ? <b>{n}</b> : null}
    </span>
  );
}

async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; view?: string; q?: string; page?: string; pp?: string; sort?: string; dir?: string }> }) {
  const sp = await searchParams;
  const { status = "all", view, q: search = "" } = sp;
  const { page: pageNo, pageSize, offset } = parsePaging(sp);
  const sort = parseSort(sp, ["order", "date", "supplier", "status", "cycle", "est", "total", "balance", "products"]);
  const { supabase, workspace } = await requireWorkspace();
  const cur = workspace.currency;
  const today = todayIn(workspace.timezone);
  if (view === "board") {
    return (
      <div className="listpage boardpage">
        <div className="pagehead">
          <div>
            <h1>Orders</h1>
            <p className="muted">Where every order is, how long it has taken, and when it is projected to end</p>
          </div>
          <div className="row">
            <ViewToggle initial="board" targetId="viewroot" listKey="orders" boardHref="/orders?view=board" ganttHref="/orders?view=gantt" />
            <Link className="btn primary hide-m" href="/orders/new">New order</Link>
          </div>
        </div>
        <OrdersBoardView supabase={supabase} workspace={workspace} today={today} query={search} />
      </div>
    );
  }
  if (view === "gantt") {
    return (
      <div className="listpage boardpage">
        <div className="pagehead">
          <div>
            <h1>Orders</h1>
            <p className="muted">Every order on one time line: how long it has taken and when it is projected to end</p>
          </div>
          <div className="row">
            <ViewToggle initial="gantt" targetId="viewroot" listKey="orders" boardHref="/orders?view=board" ganttHref="/orders?view=gantt" />
            <Link className="btn primary hide-m" href="/orders/new">New order</Link>
          </div>
        </div>
        <OrdersGanttView supabase={supabase} workspace={workspace} today={today} query={search} />
      </div>
    );
  }
  const filters: [string, string][] = [["all", "All"], ["in_production", "In production"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["pending", "Pending"], ["canceled", "Canceled"]];
  // One page of orders (the status and search are applied in the database, so they cover every order, decision 100), and the count behind each status chip.
  // Days left is worked out here, not held in the database, so that sort reads every matching order and pages them itself (decision 282).
  const byEstimate = sort?.key === "est";
  const [loaded, history, ...counts] = await Promise.all([
    loadOrdersPage(supabase, workspace.id, { status, search: search.trim(), limit: byEstimate ? 1000 : pageSize, offset: byEstimate ? 0 : offset, sort: byEstimate ? null : sort, withProducts: true }),
    // Each supplier's real average cycle, for the progress line on every card (decision 242)
    supabase.from("orders").select("supplier_id, order_date, cycle_started_on, production_done_on, delivered_on, status").eq("workspace_id", workspace.id).eq("status", "delivered").not("delivered_on", "is", null).limit(2000),
    ...filters.map(([k]) => {
      const c = supabase.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id);
      return k === "all" ? c : c.eq("status", k);
    }),
  ]);
  const typical = typicalCycles((history.data ?? []) as CycleSource[]);
  const transit = transitTimes(await loadShippingSettings(supabase, workspace.id), (history.data ?? []) as CycleSource[]);
  await addEstimateDates(supabase, workspace.id, loaded.orders);
  const pace = (o: OrderFinance) => orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? null, transit.get(o.supplier_id) ?? null);
  const moved = (o: OrderFinance) => arrivalShift(pace(o), o.production_ends_on, fmtDate);
  const timeline = (o: OrderFinance) => orderTimeline(o.status, pace(o), o.delivered_on);
  const { total } = loaded;
  const orders = byEstimate && sort ? sortByEstimate(loaded.orders, (o) => daysLeft(pace(o)), sort.dir).slice(offset, offset + pageSize) : loaded.orders;
  if (orders.length === 0 && pageNo > 1) redirect(pagingHref("/orders", { status: status === "all" ? undefined : status, view, q: search.trim() || undefined, ...sortParams(sort) }, 1, pageSize));
  const countOf = new Map<string, number>(filters.map(([k], i): [string, number] => [k, counts[i].count ?? 0]));
  const allCount = countOf.get("all") ?? 0;
  const count = (k: string) => countOf.get(k) ?? 0;
  const q = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { status: status === "all" ? undefined : status, view, q: search || undefined, ...sortParams(sort), ...over };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    return p.toString() ? `/orders?${p.toString()}` : "/orders";
  };
  const thumbs = await loadOrderThumbs(supabase, workspace.id, orders.map((o) => o.id));
  const cardsOnly = view === "cards";
  const keep = { status: status === "all" ? undefined : status, view, q: search.trim() || undefined };
  const sortChoices = ([
    ["", "Default order", undefined, undefined, null],
    ["date:desc", "Order date, newest first", "Order date", "Newest first", { key: "date", dir: "desc" }], ["date:asc", "Order date, oldest first", "Order date", "Oldest first", { key: "date", dir: "asc" }],
    ["est:asc", "Est. delivery, soonest first", "Est. delivery", "Soonest first", { key: "est", dir: "asc" }], ["est:desc", "Est. delivery, latest first", "Est. delivery", "Latest first", { key: "est", dir: "desc" }],
    ["total:desc", "Order value, highest first", "Order value", "Highest first", { key: "total", dir: "desc" }], ["total:asc", "Order value, lowest first", "Order value", "Lowest first", { key: "total", dir: "asc" }],
    ["products:desc", "Products, most first", "Products", "Most first", { key: "products", dir: "desc" }], ["products:asc", "Products, fewest first", "Products", "Fewest first", { key: "products", dir: "asc" }],
  ] as const).map(([value, label, group, short, sel]) => ({ value, label, group, short, href: pagingHref("/orders", { ...keep, ...sortParams(sel as SortSel) }, 1, pageSize) }));
  const sortValue = sort ? `${sort.key}:${sort.dir}` : "";
  const th = (label: React.ReactNode, col: string, className?: string) => <SortTh label={label} col={col} sel={sort} className={className} href={sortHref("/orders", keep, sort, col, pageSize)} />;
  const hay = (o: OrderFinance) => searchText(o.order_number, o.supplier_name, STATUS_LABEL[o.status], o.order_date, o.product_text, o.supplier_invoice_number);

  return (
    <div className="listpage">
      <div className="pagehead">
        <div>
          <h1>Orders</h1>
          <p className="muted">{allCount.toLocaleString("en-US")} purchase order{allCount === 1 ? "" : "s"}{search.trim() && <> · {total.toLocaleString("en-US")} match “{search.trim()}”</>}</p>
        </div>
        <div className="row">
          <ViewToggle initial={cardsOnly ? "cards" : "table"} targetId="viewroot" listKey="orders" boardHref="/orders?view=board" ganttHref="/orders?view=gantt" />
          <Link className="btn primary hide-m" href="/orders/new">New order</Link>
        </div>
      </div>
      <SearchRow>
        <LiveSearch initial={search} server placeholder="Search order, invoice, supplier, product or status" label="Search orders" emptyText="No orders match" />
        <SortSelect className="statusbtn" label="Status" menuLabel="Filter by status" value={status} choices={filters.map(([key, label]) => ({ value: key, label: `${label} ${count(key)}`, short: `${label} (${count(key)})`, href: q({ status: key === "all" ? undefined : key }) }))} />
        <SortSelect choices={sortChoices} value={sortValue} />
        <PageInfo base="/orders" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={total} noun="orders" />
      </SearchRow>
      <div className="chips scroll" data-has-select role="group" aria-label="Filter by status">
        {filters.map(([key, label]) => (
          <Link key={key} data-keep-q href={q({ status: key === "all" ? undefined : key })} className={`chip${status === key ? " on" : ""}`} aria-current={status === key ? "true" : undefined}>
            {label}<small>{count(key)}</small>
          </Link>
        ))}
      </div>

      {orders.length === 0 ? (
        <div className="empty">{allCount === 0 ? "No orders yet. Use New order to create your first one." : search.trim() ? `No orders match “${search.trim()}”.` : "No orders with this status."}</div>
      ) : (
        <div id="viewroot" className={cardsOnly ? "cardsview" : undefined}>
          <DataTable kind="list" className="qvrows">
              <thead>
                <tr>{th("Order", "order")}{th("Supplier", "supplier")}{th("Products", "products")}{th("Status", "status")}{th("Cycle time", "cycle")}{th(<span data-tip="Estimated arrival, or the delivery date once delivered. Green dot: delivered. Amber dot: due within 5 business days. Red dot: past the estimate." tabIndex={0}>Est. arrival</span>, "est")}{th("Total", "total", "num")}{th("Balance", "balance", "num")}<th>Files</th><th>Tracking</th><th><span className="sr">More actions</span></th></tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const t = o.totals;
                  const paidPct = t.grand > 0 ? Math.max(0, Math.min(100, Math.round((t.paid / t.grand) * 100))) : 0;
                  return (
                    <tr key={o.id} data-qv={o.id} tabIndex={0} aria-label={`Preview ${o.order_number}`} {...searchAttrs(hay(o), search)}>
                      <td><Link href={`/orders/${o.id}`} className="ono rowlink">{o.order_number}</Link><div className="small muted">{fmtDate(o.order_date)}</div></td>
                      <td className="sup"><div className="who"><Avatar name={o.supplier_name} /><span><b>{o.supplier_name}</b></span></div></td>
                      <td className="oprod"><OrderThumbStrip compact thumbs={thumbs.get(o.id)} orderNumber={o.order_number} href={`/orders/${o.id}`} /></td>
                      <td>
                        <StatusChip status={o.status} />
                      </td>
                      <td><span className="cyc">{cycleLabel(cycleDays(o, today))}</span></td>
                      <td><CompletionDate status={o.status} arrival={pace(o).arrival} deliveredOn={o.delivered_on} today={today} shift={moved(o)} /></td>
                      <td className="num"><span className="amt">{money(t.grand, cur)}{t.basis === "unrecorded" && o.status !== "canceled" && (
                        <FreightIcon />
                      )}</span></td>
                      <td className="num">
                        {o.status === "canceled" ? "—" : (
                          <div className="bal"><b className={t.net < 0 ? "pass" : undefined}>{money(Math.abs(t.net), cur)}{t.net < 0 ? " credit" : ""}</b><span className="mini" data-tip={`${paidPct}% paid`} tabIndex={0}><i style={{ width: `${paidPct}%` }} /></span></div>
                        )}
                      </td>
                      <td><Docs names={o.documents ?? []} /></td>
                      <td><Track url={o.tracking_url} number={o.order_number} /></td>
                      <td className="num menucell" data-qv-ignore><OrderRowMenu id={o.id} number={o.order_number} status={o.status} trackingUrl={o.tracking_url} paid={t.paid > 0 ? money(t.paid, cur) : null} readyOn={o.production_done_on} earliestReady={o.cycle_started_on ?? o.order_date} today={today} /></td>
                    </tr>
                  );
                })}
              </tbody>
</DataTable>
          <div className="cardgrid ocards">
            {orders.map((o) => {
              const t = o.totals;
              const tl = timeline(o);
              return (
                <div className="ocwrap" key={o.id} {...searchAttrs(hay(o), search)}>
                  <Link className="ocard" href={`/orders/${o.id}`}>
                    <div className="otop">
                      <div className="onum"><b className="mono">{o.order_number}</b></div>
                      <StatusChip status={o.status} />
                      <span className="odate small muted">{fmtDate(o.order_date)}</span>
                    </div>
                    <div className="osuprow"><div className="osup muted small">{o.supplier_name}</div><Docs names={o.documents ?? []} inCard /></div>
                    <div className="otl">
                      <span className="small muted">{tl.label}</span>
                      <span><b className="otdate">{tl.date ? fmtDate(tl.date) : "—"}</b><ShiftMark shift={moved(o)} focusable={false} /></span>
                      {tl.tone !== "none" || tl.pct > 0 ? (
                        <div className={`otbar ${tl.tone}`} role="img" aria-label={`${tl.left}${tl.right ? ", " + tl.right : ""}`}><i style={{ width: `${tl.pct}%` }} />{tl.marker !== null && <u style={{ left: `${tl.marker}%` }} />}</div>
                      ) : <div className="otbar none" aria-hidden="true" />}
                      <div className="otnote small muted"><span>{tl.left}</span><span>{tl.right}</span></div>
                    </div>
                    <OrderThumbStrip thumbs={thumbs.get(o.id)} orderNumber={o.order_number} href={`/orders/${o.id}`} />
                    <div className="ofoot">
                      <div className="ototal"><span className="amt">{money(t.grand, cur)}{t.basis === "unrecorded" && o.status !== "canceled" && <FreightIcon />}</span>{" "}
                        {o.status === "canceled" ? null : t.net < 0 ? <span className="small pass">{money(Math.abs(t.net), cur)} credit</span> : t.net === 0 ? <span className="small muted">paid in full</span> : <span className="small due">{money(t.net, cur)} due</span>}</div>
                    </div>
                  </Link>
                  <div className="ocfoot"><Track url={o.tracking_url} number={o.order_number} /><OrderRowMenu id={o.id} number={o.order_number} status={o.status} trackingUrl={o.tracking_url} paid={t.paid > 0 ? money(t.paid, cur) : null} readyOn={o.production_done_on} earliestReady={o.cycle_started_on ?? o.order_date} today={today} /></div>
                </div>
              );
            })}
          </div>
          {/* Shown instead of the table or cards while an order is open on a wide screen (decision 258): compact preview rows. */}
          <QvList label="Orders" head={["Order", "Balance"]}>
            {orders.map((o) => {
              const net = o.totals.net;
              const canceled = o.status === "canceled";
              return (
                <QvRow key={o.id} id={o.id} label={`Preview ${o.order_number}`} attrs={searchAttrs(hay(o), search)}
                  leading={<Avatar name={o.supplier_name} />} name={o.order_number}
                  aside={fmtDate(o.order_date)} sub={<ClampName tag="span" className="qvsup" name={o.supplier_name} />}
                  figure={canceled ? "—" : `${money(Math.abs(net), cur)}${net < 0 ? " credit" : ""}`}
                  chip={<StatusChip status={o.status} />} />
              );
            })}
          </QvList>
        </div>
      )}
      <div className="empty" data-live-empty data-hide />
      {orders.length > 0 && <Pagination base="/orders" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={total} noun="orders" info={false} />}
      <OrderQuickView />
    </div>
  );
}

export default timedPage("orders list", OrdersPage);
