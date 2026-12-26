import { SortBar } from "@/components/SortTh";
import { parseSort, sortHref, sortParams } from "@/lib/sort";
import { SearchRow } from "@/components/SearchRow";
import Link from "next/link";
import { supplierAverages } from "@/lib/forecast";
import { Chip } from "@/components/Chip";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PageInfo, Pagination } from "@/components/Pagination";
import { chunk, pagingHref, parsePaging, searchWords } from "@/lib/paging";
import { LiveSearch } from "@/components/LiveSearch";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { Avatar } from "@/components/Avatar";
import { supplierPhotoUrls } from "@/lib/thumbs";
import { money } from "@/lib/format";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { requireWorkspace } from "@/lib/workspace";
import { timedPage } from "@/lib/timingPage";

export const dynamic = "force-dynamic";

// wa.me wants the number as digits only, with the country code first (decision 247)
function whatsappUrl(phone: string | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 7 ? `https://wa.me/${d}` : null;
}

type Row = { id: string; name: string; contact_name: string | null; email: string | null; phone: string | null; whatsapp: string | null; archived_at: string | null; contact_photo_file_id: string | null; default_production_days: number | null };

/** How many rows each supplier has in a table, counted for just the suppliers on the page and read in pages of 1,000. */
async function countBySupplier(supabase: SupabaseClient, table: string, ws: string, ids: string[], onlyActive?: boolean): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const c of chunk(ids, 50)) {
    for (let from = 0; ; from += 1000) {
      let q = supabase.from(table).select("id, supplier_id").eq("workspace_id", ws).in("supplier_id", c);
      if (onlyActive) q = q.is("archived_at", null);
      const { data, error } = await q.order("id").range(from, from + 999);
      if (error || !data) break;
      for (const r of data as { supplier_id: string }[]) m.set(r.supplier_id, (m.get(r.supplier_id) ?? 0) + 1);
      if (data.length < 1000) break;
    }
  }
  return m;
}

async function SuppliersPage({ searchParams }: { searchParams: Promise<{ archived?: string; q?: string; page?: string; pp?: string; sort?: string; dir?: string }> }) {
  const sp = await searchParams;
  const { archived, q = "" } = sp;
  const { page: pageNo, pageSize, offset } = parsePaging(sp);
  const showArchived = archived === "1";
  const sort = parseSort(sp, ["name", "contact", "orders", "products", "spend"]);
  const SORT_COLUMN: Record<string, string> = { name: "name", contact: "contact_name", orders: "order_count", products: "product_count", spend: "spend" };
  const keep = { archived: showArchived ? "1" : undefined, q: q.trim() || undefined };
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  // One page of suppliers; the search covers every supplier (decision 100/102): each typed word must match the name, contact, email or phone.
  // A sorted list reads the suppliers_list view (it carries order count, product count and spend to sort by); the normal order reads the table.
  let query = supabase.from(sort ? "suppliers_list" : "suppliers").select("id, name, contact_name, email, phone, whatsapp, archived_at, contact_photo_file_id, default_production_days", { count: "exact" }).eq("workspace_id", ws);
  if (!showArchived) query = query.is("archived_at", null);
  for (const w of searchWords(q)) query = query.or(`name.ilike.*${w}*,contact_name.ilike.*${w}*,email.ilike.*${w}*,phone.ilike.*${w}*`);
  const [pageRes, activeRes] = await Promise.all([
    (sort ? query.order(SORT_COLUMN[sort.key], { ascending: sort.dir === "asc", nullsFirst: false }) : query).order("name").order("id").range(offset, offset + pageSize - 1),
    supabase.from("suppliers").select("id", { count: "exact", head: true }).eq("workspace_id", ws).is("archived_at", null),
  ]);
  if (pageRes.error) throw new Error(`Could not load suppliers: ${pageRes.error.message}`);
  const rows = (pageRes.data ?? []) as Row[];
  const total = pageRes.count ?? rows.length;
  if (rows.length === 0 && pageNo > 1) redirect(pagingHref("/suppliers", { ...keep, ...sortParams(sort) }, 1, pageSize));
  const ids = rows.map((r) => r.id);
  const [orderCount, productCount, photos, spendRes, historyRes, everyoneRes] = await Promise.all([
    countBySupplier(supabase, "orders", ws, ids),
    countBySupplier(supabase, "supplier_products", ws, ids, true),
    supplierPhotoUrls(supabase, ws, rows),
    // Total paid to each supplier on this page (decision 120); if the database function is not there yet, spend simply shows as a dash.
    ids.length ? supabase.rpc("supplier_spend", { p_workspace: ws, p_supplier_ids: ids }) : Promise.resolve({ data: [], error: null }),
    // Each supplier's real average cycle (delivered orders), for the card (decision 247)
    ids.length ? supabase.from("orders").select("supplier_id, order_date, cycle_started_on, production_done_on, delivered_on, status").eq("workspace_id", ws).in("supplier_id", ids).or("status.eq.delivered,production_done_on.not.is.null").limit(2000) : Promise.resolve({ data: [], error: null }),
    supabase.from("suppliers").select("id").eq("workspace_id", ws).limit(5000),
  ]);
  const spend = spendRes.error ? null : new Map(((spendRes.data ?? []) as { supplier_id: string; spend: number | string }[]).map((r) => [r.supplier_id, Number(r.spend)]));
  const activeCount = activeRes.count ?? 0;
  const finished = (historyRes.data ?? []) as (Parameters<typeof supplierAverages>[0][number] & { supplier_id: string })[];
  const cycles = new Map(ids.flatMap((sid): [string, { days: number; orders: number }][] => { const a = supplierAverages(finished.filter((o) => o.supplier_id === sid)); return a ? [[sid, { days: a.cycle, orders: a.orders }]] : []; }));
  // Everything paid to every supplier, so each card can show its share of it
  let allSpend: number | null = null;
  if (spend && !everyoneRes.error) {
    const everyone = ((everyoneRes.data ?? []) as { id: string }[]).map((r) => r.id);
    const parts = await Promise.all(chunk(everyone, 300).map((c) => supabase.rpc("supplier_spend", { p_workspace: ws, p_supplier_ids: c })));
    allSpend = parts.some((x) => x.error) ? null : parts.reduce((n, x) => n + ((x.data ?? []) as { spend: number | string }[]).reduce((m, r) => m + Number(r.spend), 0), 0);
  }
  const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

  return (
    <div className="listpage">
      <div className="pagehead">
        <div>
          <h1>Suppliers</h1>
          <p className="muted">{activeCount.toLocaleString("en-US")} active{q.trim() && <> · {total.toLocaleString("en-US")} match “{q.trim()}”</>}</p>
        </div>
        <div className="row">
          <Link className="btn primary" href="/suppliers/new">New supplier</Link>
        </div>
      </div>
      <SearchRow>
        <LiveSearch initial={q} server placeholder="Search name, contact, email or phone" label="Search suppliers" emptyText="No suppliers match" />
        <PageInfo base="/suppliers" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={total} noun="suppliers" />
      </SearchRow>
      <div className="chips scroll" role="group" aria-label="Archived suppliers">
        <Link className={`chip${!showArchived ? " on" : ""}`} href={pagingHref("/suppliers", sortParams(sort), 1)} data-keep-q>Active</Link>
        <Link className={`chip${showArchived ? " on" : ""}`} href={pagingHref("/suppliers", { archived: "1", ...sortParams(sort) }, 1)} data-keep-q>Include archived</Link>
      </div>
      <SortBar options={[["name", "Name"], ["contact", "Contact"], ["orders", "Orders"], ["products", "Products"], ["spend", "Total spend"]]} sel={sort} hrefFor={(k) => sortHref("/suppliers", keep, sort, k, pageSize)} />
      {rows.length === 0 ? <div className="empty">{q.trim() ? `No suppliers match “${q.trim()}”.` : "No suppliers yet."}</div> : (
        <div className="cardgrid">
          {rows.map((s) => (
            <div key={s.id} className="scwrap" {...searchAttrs(searchText(s.name, s.contact_name, s.email, s.phone, s.whatsapp), q)}>
            <Link className="scard" href={`/suppliers/${s.id}`}>
              <div className="stop">
                {photos.get(s.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photos.get(s.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={s.name} round />}
                <span className="sct small muted">{s.contact_name ?? "No contact yet"}</span>
                {s.archived_at && <Chip tone="muted">Archived</Chip>}
              </div>
              <div className="snm">{s.name}</div>
              {(() => {
                const mine = spend ? spend.get(s.id) ?? 0 : null;
                const share = mine !== null && allSpend ? Math.round((mine / allSpend) * 100) : null;
                const orders = orderCount.get(s.id) ?? 0, products = productCount.get(s.id) ?? 0;
                return (
                  <div className="sspend">
                    <span className="small muted" data-tip="Everything paid to this supplier so far: deposits, balances and shipping. Voided payments are left out." tabIndex={0}>Total spend</span>
                    <b className="sbig">{mine === null ? "—" : money(mine, workspace.currency)}</b>
                    <span className="otbar"><i style={{ width: `${share ?? 0}%` }} /></span>
                    <span className="otnote small muted"><span>{share === null ? "" : `${share}% of all spend`}</span><span>{orders} order{orders === 1 ? "" : "s"} · {products} product{products === 1 ? "" : "s"}</span></span>
                  </div>
                );
              })()}
              <div className="sfoot">
                <div><span className="small muted">Avg. cycle time</span><b data-tip={cycles.get(s.id) ? `Average of ${cycles.get(s.id)!.orders} finished order${cycles.get(s.id)!.orders === 1 ? "" : "s"}, production start to delivery` : "No delivered orders with a ready date yet"} tabIndex={0}>{cycles.get(s.id) ? days(cycles.get(s.id)!.days) : "—"}</b></div>
                <div><span className="small muted">Default production</span><b data-tip="Business days from the order to the estimated ship date" tabIndex={0}>{s.default_production_days ? days(s.default_production_days) : "Not set"}</b></div>
              </div>
            </Link>
            {whatsappUrl(s.whatsapp) && <WhatsAppLink className="swa" href={whatsappUrl(s.whatsapp)!} digits={(s.whatsapp ?? "").replace(/\D/g, "")} tip="Message on WhatsApp" label={`Message ${s.name} on WhatsApp`}><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.2-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.100 1.300 2.400 1.500.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.900.9c.3.1.4.2.5.3.1.2.1.700-.1 1.300Z"/></svg>WhatsApp</WhatsAppLink>}
            </div>
          ))}
        </div>
      )}
      <div className="empty" data-live-empty data-hide />
      {rows.length > 0 && <Pagination base="/suppliers" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={total} noun="suppliers" info={false} />}
    </div>
  );
}

export default timedPage("suppliers list", SuppliersPage);
