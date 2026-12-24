import { loadMemberships } from "@/lib/productMemberships";
import { describe, type Named } from "@/lib/memberships";
import { SortBar, SortTh } from "@/components/SortTh";
import { SortSelect } from "@/components/SortSelect";
import { activityLabel, fmtActivityDate, fmtActivityFull, fmtActivityShort } from "@/lib/activity";
import { parseSort, sortChoicesFor, sortHref, sortParams } from "@/lib/sort";
import { SearchRow } from "@/components/SearchRow";
import Link from "next/link";
import { RowMenu } from "@/components/RowMenu";
import { stockLabel } from "@/lib/stock";
import { stockLine } from "@/lib/stockLine";
import { loadMarginPcts } from "@/lib/marginData";
import { Chip } from "@/components/Chip";
import { redirect } from "next/navigation";
import { ImportUndoBanner } from "@/components/ImportUndoBanner";
import { Avatar, productPalette } from "@/components/Avatar";
import { ViewToggle } from "@/components/ViewToggle";
import { LiveSearch } from "@/components/LiveSearch";
import { ClampName } from "@/components/ClampName";
import { ProductQuickView } from "@/components/ProductQuickView";
import { HoverCard } from "@/components/HoverCard";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { supplierSummary } from "@/lib/hoverPosition";
import { PageInfo, Pagination } from "@/components/Pagination";
import { chunk, pagingHref, parsePaging } from "@/lib/paging";
import { productImageUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";
import { isCovered, loadOnOrder, type OnOrder } from "@/lib/onOrder";
import { OnOrderChip } from "@/components/OnOrderChip";
import { todayIn } from "@/lib/forecast";
import { parseShow } from "@/lib/productShow";
import { BulkBar } from "@/components/ProductSelection";
import { RowSelect, SelectAll, SelectionProvider } from "@/components/TableSelection";
import { timedPage } from "@/lib/timingPage";
import { DataTable } from "@/components/DataTable";

type Product = { archived_at?: string | null; id: string; name: string; sku: string; gtin: string | null; msrp: number | null; category_id: string | null; subcategory_id: string | null; primary_image_file_id: string | null };
type Level = { product_id: string; cartons_on_hand: number; needs_reorder: boolean; stock_status: "none" | "out" | "reorder" | "ok" };

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

/** The stock tag. A low product that an In production or Shipped order covers reads "On order · PO-…" instead of the red Reorder (decision 218). */
function StockTag({ lv, on, bare = false }: { lv: Level | undefined; on?: OnOrder; bare?: boolean }) {
  if (!lv) return null;
  if (lv.stock_status === "none") return <Chip>No stock recorded</Chip>;
  if (lv.stock_status === "out") return isCovered(on) ? <OnOrderChip o={on} out bare={bare} /> : <Chip tone="bad">Out of stock · reorder</Chip>;
  if (lv.stock_status === "reorder") return isCovered(on) ? <OnOrderChip o={on} bare={bare} /> : <Chip tone="bad">Reorder</Chip>;
  return <Chip tone="good">In stock</Chip>;
}

/** The first supplier added, and "+ N" for the others; hovering the +N lists every supplier. */
function SupplierCell({ names }: { names: string[] }) {
  const { first, more } = supplierSummary(names);
  if (!first) return <span className="muted">—</span>;
  return (
    <span className="supcell">
      <span className="supname">{first}</span>
      {more > 0 && (
        <HoverCard label={`${names.length} suppliers. Show all`} content={
          <>
            <p className="hctitle">Suppliers ({names.length})</p>
            <ul className="hclist">{names.map((n, i) => <li key={n}><span>{n}</span>{i === 0 && <small>first added</small>}</li>)}</ul>
          </>
        }><span className="supmore">+{more}</span></HoverCard>
      )}
    </span>
  );
}

async function CataloguePage({ searchParams }: { searchParams: Promise<{ q?: string; view?: string; page?: string; pp?: string; sort?: string; dir?: string; show?: string }> }) {
  const sp = await searchParams;
  const { q = "", view } = sp;
  const show = parseShow(sp.show);
  const { page: pageNo, pageSize, offset } = parsePaging(sp);
  const sort = parseSort(sp, ["name", "category", "supplier", "msrp", "cartons", "activity"]);
  const keep = { q: q.trim() || undefined, view, show: show === "active" ? undefined : show };
  const th = (label: string, col: string, className?: string) => <SortTh label={label} col={col} sel={sort} className={className} href={sortHref("/catalogue", keep, sort, col, pageSize)} />;
  const { supabase, workspace } = await requireWorkspace();

  // One page of products at a time. A search looks through every product (decision 99); the live filter in the browser only
  // covers the rows already on screen, so it is followed by this.
  const [pageRes, countRes, archivedRes, categoriesRes, subcategoriesRes] = await Promise.all([
    supabase.rpc("search_products", { p_workspace: workspace.id, p_query: q.trim(), p_limit: pageSize, p_offset: offset, p_archived: show, ...(sort ? { p_sort: sort.key, p_dir: sort.dir } : {}) }),
    show === "all" ? supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id)
      : show === "archived" ? supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).not("archived_at", "is", null)
      : supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).is("archived_at", null),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).not("archived_at", "is", null),
    supabase.from("categories").select("id, name").eq("workspace_id", workspace.id).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", workspace.id).order("sort_order"),
  ]);
  if (pageRes.error) return <div className="empty">Products could not be loaded ({pageRes.error.message}). If this is a new database, the latest database change (search_products) may not have been applied yet.</div>;
  const rows = (pageRes.data ?? []) as (Product & { total: number | string })[];
  const matching = rows.length > 0 ? Number(rows[0].total) : 0;
  // Asked for a page past the end (a stale link, or a search that now has fewer results): go to the first page.
  if (rows.length === 0 && pageNo > 1) redirect(pagingHref("/catalogue", { ...keep, ...sortParams(sort) }, 1, pageSize));
  const totalAll = countRes.count ?? matching;
  const archivedCount = archivedRes.count ?? 0;
  const showLabel = show === "archived" ? "archived product" : "product";
  const all: Product[] = rows;
  const ids = all.map((p) => p.id);

  const [levelChunks, priceChunks, marginPcts] = await Promise.all([
    Promise.all(chunk(ids, 50).map((c) => supabase.from("inventory_levels").select("product_id, cartons_on_hand, needs_reorder, stock_status").eq("workspace_id", workspace.id).in("product_id", c))),
    Promise.all(chunk(ids, 50).map((c) => supabase.from("supplier_products").select("id, product_id, supplier_id, created_at").eq("workspace_id", workspace.id).is("archived_at", null).in("product_id", c))),
    loadMarginPcts(supabase, workspace.id, all.map((p) => ({ id: p.id, msrp: p.msrp }))),
  ]);
  const supplierRes = await supabase.from("suppliers").select("id, name").eq("workspace_id", workspace.id);

  const memberOf = await loadMemberships(supabase, workspace.id, ids);
  const catList = ((categoriesRes.data ?? []) as Named[]);
  const subList = ((subcategoriesRes.data ?? []) as { id: string; name: string; category_id: string }[]);
  const labelsOf = (id: string) => describe(memberOf.get(id) ?? [], catList, subList);
  /** The overflow menu of a row or card, in one order everywhere (decision 208). */
  const rowMenuItems = (id: string) => [{ label: "Edit product", href: `/catalogue/${id}/edit` }, { label: "New order", href: `/orders/new?product=${id}` }, { label: "View details", href: `/catalogue/${id}` }];
  // inventory_levels comes from the inventory migration; if it is not applied yet the column just shows a dash.
  const levelRows: Level[] = levelChunks.flatMap((r) => (r.error ? [] : ((r.data ?? []) as Level[])));
  const levels = new Map<string, Level>(levelRows.map((l): [string, Level] => [l.product_id, l]));
  const oo = await loadOnOrder(supabase, workspace.id, levelRows.filter((l) => l.stock_status === "reorder" || l.stock_status === "out").map((l) => l.product_id), todayIn(workspace.timezone));

  // Each product's suppliers, in the order their prices were added (archived prices are left out), for the Supplier column.
  const supplierNames = new Map<string, string>((supplierRes.data ?? []).map((x): [string, string] => [x.id as string, x.name as string]));
  const suppliersOf = new Map<string, string[]>();
  const priceRows = priceChunks.flatMap((r) => (r.error ? [] : ((r.data ?? []) as { id: string; product_id: string; supplier_id: string; created_at: string }[])));
  for (const r of priceRows.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    const name = supplierNames.get(r.supplier_id);
    if (!name) continue;
    const list = suppliersOf.get(r.product_id) ?? [];
    if (!list.includes(name)) list.push(name);
    suppliersOf.set(r.product_id, list);
  }

  const products = all; // the search box filters the rows on screen at once, then searches every product (decision 99)
  const hay = (p: Product) => searchText(p.name, p.sku, p.gtin, ...(suppliersOf.get(p.id) ?? []), ...labelsOf(p.id).flatMap((d) => [d.category, d.subcategory]));
  const images = await productImageUrls(supabase, workspace.id, products);
  // When each product on this page last had activity, and what it was (decision 166). If the database change is not applied yet, the column shows a dash.
  const activityRes = await supabase.rpc("product_last_activity", { p_workspace: workspace.id, p_products: products.map((p) => p.id) });
  const activity = new Map<string, { at: string; kind: string }>(((activityRes.error ? [] : activityRes.data) ?? []).map((a: { product_id: string; at: string; kind: string }): [string, { at: string; kind: string }] => [a.product_id, { at: a.at, kind: a.kind }]));
  const lastCell = (id: string) => { const a = activity.get(id); return a ? { date: fmtActivityDate(a.at, workspace.timezone), short: fmtActivityShort(a.at, workspace.timezone), what: activityLabel(a.kind), tip: `${activityLabel(a.kind)}\n${fmtActivityFull(a.at, workspace.timezone)}` } : null; };
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.currency });

  return (
    <SelectionProvider className="listpage">
      <ImportUndoBanner workspaceId={workspace.id} />
      <div className="pagehead">
        <div>
          <h1>Catalogue</h1>
          <p className="muted">
            {totalAll.toLocaleString("en-US")} {showLabel}{totalAll === 1 ? "" : "s"} in {workspace.name}{q.trim() && <> · {matching.toLocaleString("en-US")} match “{q.trim()}”</>}
          </p>
        </div>
        <div className="row">
          <Link href="/catalogue/categories" className="btn">Categories &amp; subcategories</Link>
          <Link href="/catalogue/import" className="btn">Import</Link>
          <ViewToggle initial={view === "cards" ? "cards" : "table"} targetId="viewroot" listKey="catalogue" />
          <Link className="btn primary" href="/catalogue/new">New product</Link>
        </div>
      </div>
      <SearchRow>
        <LiveSearch initial={q} server placeholder="Search name, SKU, barcode, category or supplier" label="Search products" emptyText="No products match" />
        <SortSelect className="statusbtn" label="Show" menuLabel="Filter products" value={show} choices={([["active", "Active"], ["archived", `Archived (${archivedCount})`], ["all", "All"]] as const).map(([k, l]) => ({ value: k, label: l, href: pagingHref("/catalogue", { ...keep, ...sortParams(sort), show: k === "active" ? undefined : k }, 1, pageSize) }))} />
        <SortSelect className="splitonly" value={sort ? `${sort.key}:${sort.dir}` : ""} choices={sortChoicesFor("/catalogue", keep, pageSize, [
          ["name", "Name", ["asc", "A to Z"], ["desc", "Z to A"]],
          ["category", "Category", ["asc", "A to Z"], ["desc", "Z to A"]],
          ["supplier", "Supplier", ["asc", "A to Z"], ["desc", "Z to A"]],
          ["msrp", "MSRP", ["desc", "Highest first"], ["asc", "Lowest first"]],
          ["cartons", "In stock", ["asc", "Fewest first"], ["desc", "Most first"]],
          ["activity", "Last activity", ["desc", "Newest first"], ["asc", "Oldest first"]],
        ])} />
        <PageInfo base="/catalogue" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={matching} noun="products" />
      </SearchRow>
      {(archivedCount > 0 || show !== "active") && (
        <div className="chips" data-has-select role="group" aria-label="Show">
          {([["active", "Active"], ["archived", `Archived ${archivedCount}`], ["all", "All"]] as const).map(([k, l]) => (
            <Link key={k} data-keep-q href={pagingHref("/catalogue", { ...keep, ...sortParams(sort), show: k === "active" ? undefined : k }, 1, pageSize)} className={`chip${show === k ? " on" : ""}`} aria-current={show === k ? "true" : undefined}>{l}</Link>
          ))}
        </div>
      )}
      <BulkBar archivedView={show === "archived"} pageIds={ids} />

      {totalAll === 0 ? (
        <div className="empty">{show === "archived" ? "No archived products." : "No products yet. Use New product to add your first one, or import them from Shopify."}</div>
      ) : (
        <div id="viewroot" className={view === "cards" ? "cardsview" : undefined}>
          <SortBar options={[["name", "Name"], ["category", "Category"], ["supplier", "Supplier"], ["msrp", "MSRP"], ["cartons", "In stock"], ["activity", "Last activity"]]} sel={sort} hrefFor={(k) => sortHref("/catalogue", keep, sort, k, pageSize)} />
          <DataTable kind="list" selectable className="qvtable">
              <thead>
                <tr><SortTh label="Product" col="name" sel={sort} className="selhead" href={sortHref("/catalogue", keep, sort, "name", pageSize)} lead={<span className="headsel"><SelectAll ids={ids} /></span>} />{th("Category · Subcategory", "category")}{th("Supplier", "supplier")}{th("MSRP", "msrp", "num")}{th("In stock", "cartons", "num")}<th>Status</th>{th("Last activity", "activity", "c-act")}<th className="num"><span className="sr">More actions</span></th></tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const lv = levels.get(p.id);
                  return (
                    <tr key={p.id} className={[lv && (lv.stock_status === "reorder" || lv.stock_status === "out") ? "flag" : "", p.archived_at ? "archived" : ""].join(" ").trim() || undefined} data-qv={p.id} tabIndex={0} aria-label={`Quick view of ${p.name}`} {...searchAttrs(hay(p), q)}>
                      <td className="sup">
                        <div className="who"><span className="thumbsel">{images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={p.name} />}<span className="rowsel" data-qv-ignore><RowSelect id={p.id} name={p.name} /></span></span><span><Link className="rowlink" href={`/catalogue/${p.id}`}><b>{p.name}</b></Link><span className="mono muted small">{p.sku}</span></span>{p.archived_at && <Chip>Archived</Chip>}</div>
                      </td>
                      <td className="sup">
                        {labelsOf(p.id).length === 0 ? "—" : labelsOf(p.id).map((d) => <div key={d.key}>{d.category}{d.subcategory && <span className="muted small"> · {d.subcategory}</span>}</div>)}
                      </td>
                      <td className="sup"><SupplierCell names={suppliersOf.get(p.id) ?? []} /></td>
                      <td className="num">{p.msrp == null ? "—" : money.format(Number(p.msrp))}</td>
                      <td className="num stockcol">{lv ? stockLabel(lv.cartons_on_hand) : "—"}</td>
                      <td><StockTag lv={lv} on={oo.covered.get(p.id)} /></td>
                      <td className="sup c-act">{(() => { const la = lastCell(p.id); return la ? <span tabIndex={0} data-tip={la.tip}>{la.date}<span className="muted small"> · {la.what}</span></span> : "—"; })()}</td>
                      <td className="num menucell"><RowMenu label={`More actions for ${p.name}`} items={rowMenuItems(p.id)} /></td>
                    </tr>
                  );
                })}
              </tbody>
</DataTable>
          <div className="cardgrid pgrid ocards">
            {products.map((p) => {
              const lv = levels.get(p.id);
              const [bg, fg] = productPalette(p.name);
              const sl = stockLine(lv, lastCell(p.id)?.short ?? null);
              return (
                <div key={p.id} className={`pcard${p.archived_at ? " archived" : ""}`} data-qv={p.id} tabIndex={0} aria-label={`Quick view of ${p.name}`} {...searchAttrs(hay(p), q)}>
                  <span className="cardsel" data-qv-ignore><RowSelect id={p.id} name={p.name} /></span>
                  <div className="pimg" style={{ background: bg, color: fg }}>{images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <span className="ph">{(p.name.match(/[A-Za-z0-9]/) ?? ["?"])[0].toUpperCase()}</span>}</div>
                  <div className="pbody">
                    <div className="ptop">
                      <span className="mono small muted psku" data-tip={p.gtin ? `GTIN ${p.gtin}` : undefined} tabIndex={p.gtin ? 0 : undefined}>{p.sku}</span>
                      <span className="pchip" data-qv-ignore>{p.archived_at ? <Chip>Archived</Chip> : <StockTag lv={lv} on={oo.covered.get(p.id)} bare />}</span>
                    </div>
                    <Link className="ptitlelink pnm" href={`/catalogue/${p.id}`} data-tip={p.name}><b>{p.name}</b></Link>
                    {sl && (
                      <div className="pstock">
                        <span className="small muted">On hand</span>
                        <b className="pbig">{sl.big}</b>
                        <span className={`otbar${sl.tone === "low" ? " over" : sl.tone === "none" ? " none" : ""}`}><i style={{ width: `${sl.pct}%` }} /><u style={{ left: `${sl.marker}%` }} /></span>
                        <span className="otnote small muted"><span>{sl.note}</span></span>
                      </div>
                    )}
                    <div className="pcfoot">
                      <span className="pprice"><b>{p.msrp == null ? "—" : money.format(Number(p.msrp))}</b><span className="small muted">{marginPcts.get(p.id) == null ? "no margin yet" : `${(marginPcts.get(p.id) as number).toFixed(1)}% margin`}</span></span>
                      <span className="pcardmenu" data-qv-ignore><RowMenu label={`More actions for ${p.name}`} items={rowMenuItems(p.id)} /></span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Shown instead of the table or cards while a product is open on a wide screen (decision 155): compact preview rows. */}
          <div className="qvlist" aria-label="Products">
            {products.map((p) => {
              const lv = levels.get(p.id);
              return (
                <div key={p.id} className={`qvitem${p.archived_at ? " archived" : ""}`} data-qv={p.id} tabIndex={0} aria-label={`Preview ${p.name}`} {...searchAttrs(hay(p), q)}>
                  {images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={p.name} />}
                  <span className="qvtext"><ClampName name={p.name} />
                    <span className="qvsub"><span className="mono muted small">{p.sku}{lv ? " · " : ""}{lv && <span className={lv && (lv.stock_status === "reorder" || lv.stock_status === "out") ? "qvlow" : undefined}>{lv.cartons_on_hand} on hand</span>}</span>{p.archived_at ? <Chip>Archived</Chip> : lv && (lv.stock_status === "reorder" || lv.stock_status === "out") ? <StockTag lv={lv} on={oo.covered.get(p.id)} bare /> : null}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {totalAll > 0 && all.length === 0 && <div className="empty">No products match “{q.trim()}”.</div>}
      <div className="empty" data-live-empty data-hide />
      {totalAll > 0 && <Pagination base="/catalogue" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={matching} noun="products" info={false} />}
      <ProductQuickView />
    </SelectionProvider>
  );
}

export default timedPage("catalogue list", CataloguePage);
