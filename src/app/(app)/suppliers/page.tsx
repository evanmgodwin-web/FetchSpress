import { SortBar } from "@/components/SortTh";
import { parseSort, sortHref, sortParams } from "@/lib/sort";
import { SearchRow } from "@/components/SearchRow";
import Link from "next/link";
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
import { requireWorkspace } from "@/lib/workspace";
import { timedPage } from "@/lib/timingPage";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; contact_name: string | null; email: string | null; phone: string | null; archived_at: string | null; contact_photo_file_id: string | null };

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
  let query = supabase.from(sort ? "suppliers_list" : "suppliers").select("id, name, contact_name, email, phone, archived_at, contact_photo_file_id", { count: "exact" }).eq("workspace_id", ws);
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
  const [orderCount, productCount, photos, spendRes] = await Promise.all([
    countBySupplier(supabase, "orders", ws, ids),
    countBySupplier(supabase, "supplier_products", ws, ids, true),
    supplierPhotoUrls(supabase, ws, rows),
    // Total paid to each supplier on this page (decision 120); if the database function is not there yet, spend simply shows as a dash.
    ids.length ? supabase.rpc("supplier_spend", { p_workspace: ws, p_supplier_ids: ids }) : Promise.resolve({ data: [], error: null }),
  ]);
  const spend = spendRes.error ? null : new Map(((spendRes.data ?? []) as { supplier_id: string; spend: number | string }[]).map((r) => [r.supplier_id, Number(r.spend)]));
  const activeCount = activeRes.count ?? 0;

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
            <Link key={s.id} className="scard" href={`/suppliers/${s.id}`} {...searchAttrs(searchText(s.name, s.contact_name, s.email, s.phone), q)}>
              <div className="ptop">
                {photos.get(s.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photos.get(s.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={s.name} round />}
                <div className="pname"><b>{s.name}</b><span className="small muted">{s.contact_name ?? "No contact yet"}</span></div>
                {s.archived_at && <Chip tone="muted">Archived</Chip>}
              </div>
              <div className="ostats">
                <div><span>Phone</span><b className="mono">{s.phone ?? "—"}</b></div>
                <div><span>Orders</span><b>{orderCount.get(s.id) ?? 0}</b></div>
                <div><span>Products</span><b>{productCount.get(s.id) ?? 0}</b></div>
                <div><span data-tip="Everything paid to this supplier so far: deposits, balances and shipping. Voided payments are left out." tabIndex={0}>Total spend</span><b>{spend ? money(spend.get(s.id) ?? 0, workspace.currency) : "—"}</b></div>
              </div>
            </Link>
          ))}
        </div>
      )}
      <div className="empty" data-live-empty data-hide />
      {rows.length > 0 && <Pagination base="/suppliers" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={total} noun="suppliers" info={false} />}
    </div>
  );
}

export default timedPage("suppliers list", SuppliersPage);
