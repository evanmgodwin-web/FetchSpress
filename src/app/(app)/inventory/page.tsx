import Link from "next/link";
import { RowMenu } from "@/components/RowMenu";
import { SortTh } from "@/components/SortTh";
import { parseSort, sortChoicesFor, sortHref, sortParams } from "@/lib/sort";
import { SortSelect } from "@/components/SortSelect";
import { SearchRow } from "@/components/SearchRow";
import { redirect } from "next/navigation";
import { Chip } from "@/components/Chip";
import { InventoryTabs } from "@/components/InventoryTabs";
import { requireWorkspace } from "@/lib/workspace";
import { LiveSearch } from "@/components/LiveSearch";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { BreakCarton } from "@/components/BreakCarton";
import { CartonCount } from "@/components/CartonCount";
import { PageInfo, Pagination } from "@/components/Pagination";
import { chunk, pagingHref, parsePaging } from "@/lib/paging";
import { allRows } from "@/lib/pagedProducts";
import { undoBreak } from "./actions";
import { timedPage } from "@/lib/timingPage";
import { Avatar } from "@/components/Avatar";
import { productImageUrls } from "@/lib/thumbs";
import { DataTable } from "@/components/DataTable";
import { StatTile, StatTiles } from "@/components/StatTile";
import { isCovered, loadOnOrder } from "@/lib/onOrder";
import { OnOrderChip } from "@/components/OnOrderChip";
import { ClampName } from "@/components/ClampName";
import { InventoryQuickView } from "@/components/InventoryQuickView";
import { todayIn } from "@/lib/forecast";

export const dynamic = "force-dynamic";

type Level = { product_id: string; cartons_on_hand: number; needs_reorder: boolean; stock_status: "none" | "out" | "reorder" | "ok" };
type ProductRow = { id: string; name: string; sku: string; primary_image_file_id: string | null };

async function InventoryPage({ searchParams }: { searchParams: Promise<{ q?: string; note?: string; undo?: string; error?: string; page?: string; pp?: string; sort?: string; dir?: string; stock?: string }> }) {
  const sp = await searchParams;
  const { q = "", note, undo, error } = sp;
  const { page: pageNo, pageSize, offset } = parsePaging(sp);
  const sort = parseSort(sp, ["name", "cartons"]);
  // The stock filter (decision 265): the same words as the chips in the Status column.
  const stock = (["reorder", "onorder", "out", "ok", "none"] as const).find((k) => k === sp.stock) ?? "all";
  const keep = { q: q.trim() || undefined, stock: stock === "all" ? undefined : stock };
  const th = (label: string, col: string, className?: string) => <SortTh label={label} col={col} sel={sort} className={className} href={sortHref("/inventory", keep, sort, col, pageSize)} />;
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const search = (limit: number, from: number) => supabase.rpc("search_products", { p_workspace: ws, p_query: q.trim(), p_limit: limit, p_offset: from, p_archived: "all", ...(sort ? { p_sort: sort.key, p_dir: sort.dir } : {}) });
  const searchEvery = async () => {
    const out: unknown[] = [];
    for (let from = 0; ; from += 500) {
      const r = await search(500, from);
      if (r.error) return r;
      out.push(...(r.data ?? []));
      if ((r.data ?? []).length < 500) return { data: out, error: null };
    }
  };

  // One page of products (a search looks through every product, decision 99), plus the totals across the whole workspace.
  const [pageRes, countRes, allLevels] = await Promise.all([
    // With a stock filter every match is read (500 at a time, the most one call returns) and then narrowed and paged here.
    stock === "all" ? search(pageSize, offset) : searchEvery(),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", ws),
    allRows<Level>(supabase, "inventory_levels", ws, "product_id, cartons_on_hand, needs_reorder, stock_status", "product_id"),
  ]);
  if (pageRes.error) return <div className="empty">Products could not be loaded ({pageRes.error.message}). If this is a new database, the latest database change (search_products) may not have been applied yet.</div>;
  if (allLevels === null) throw new Error("Inventory is not set up in the database yet. Apply the inventory migration.");

  const levels = new Map<string, Level>(allLevels.map((l): [string, Level] => [l.product_id, l]));
  // Low products already covered by an In production or Shipped order are "on order", not to-do (decision 218).
  const flagged = allLevels.filter((l) => l.needs_reorder).map((l) => l.product_id);
  const oo = await loadOnOrder(supabase, ws, flagged, todayIn(workspace.timezone));
  const onOrderCount = flagged.filter((id) => isCovered(oo.covered.get(id))).length;
  const reorder = flagged.length - onOrderCount;
  const inStockFilter = (id: string, key: typeof stock) => {
    const st = levels.get(id)?.stock_status ?? "none";
    const low = st === "reorder" || st === "out";
    const covered = isCovered(oo.covered.get(id));
    return key === "all" || (key === "reorder" ? low && !covered : key === "onorder" ? low && covered : st === key);
  };
  const filters = ([["all", "All"], ["reorder", "Reorder soon"], ["onorder", "On order"], ["out", "Out of stock"], ["ok", "In stock"], ["none", "No stock recorded"]] as const)
    .map(([key, label]) => ({ key, label, count: allLevels.filter((l) => inStockFilter(l.product_id, key)).length, href: pagingHref("/inventory", { ...keep, ...sortParams(sort), stock: key === "all" ? undefined : key }, 1, pageSize) }));

  const found = (pageRes.data ?? []) as (ProductRow & { total: number | string })[];
  const narrowed = stock === "all" ? found : found.filter((p) => inStockFilter(p.id, stock));
  const rows = stock === "all" ? found : narrowed.slice(offset, offset + pageSize);
  const matching = stock !== "all" ? narrowed.length : found.length > 0 ? Number(found[0].total) : 0;
  if (rows.length === 0 && pageNo > 1) redirect(pagingHref("/inventory", { ...keep, ...sortParams(sort) }, 1, pageSize));
  const totalAll = countRes.count ?? matching;
  const products = rows; // the search box filters the rows on screen at once, then searches every product
  const images = await productImageUrls(supabase, ws, products);
  const totalCartons = allLevels.reduce((n, l) => n + l.cartons_on_hand, 0);

  return (
    <div className="listpage">
      <div className="pagehead">
        <div>
          <h1>Inventory</h1>
          <p className="muted">Cartons on hand for every product</p>
        </div>
      </div>
      <SearchRow>
        <LiveSearch initial={q} server placeholder="Search name, SKU, barcode, category or supplier" label="Search products" emptyText="No products match" />
        <SortSelect className="statusbtn" label="Stock" menuLabel="Filter by stock" value={stock} choices={filters.map((f) => ({ value: f.key, label: `${f.label} ${f.count}`, short: `${f.label} (${f.count})`, href: f.href }))} />
        <SortSelect className="splitonly" value={sort ? `${sort.key}:${sort.dir}` : ""} choices={sortChoicesFor("/inventory", keep, pageSize, [
          ["name", "Name", ["asc", "A to Z"], ["desc", "Z to A"]],
          ["cartons", "In stock", ["asc", "Fewest first"], ["desc", "Most first"]],
        ])} />
        <PageInfo base="/inventory" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={matching} noun="products" />
      </SearchRow>
      <InventoryTabs active="onhand" />
      <div className="chips scroll" data-has-select role="group" aria-label="Filter by stock">
        {filters.map((f) => (
          <Link key={f.key} data-keep-q href={f.href} className={`chip${stock === f.key ? " on" : ""}`} aria-current={stock === f.key ? "true" : undefined}>{f.label}<small>{f.count}</small></Link>
        ))}
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {note && (
        <div className="notice row spread" role="status">
          <span>{note}</span>
          {undo && (
            <form action={undoBreak}>
              <input type="hidden" name="event_id" value={undo} />
              <button type="submit">Undo</button>
            </form>
          )}
        </div>
      )}
      <StatTiles label="Inventory summary">
        <StatTile label="Products" value={totalAll.toLocaleString("en-US")} sub="active in the catalogue" />
        <StatTile label="Cartons on hand" value={totalCartons} sub="across every product" />
        <StatTile label="Reorder soon" value={reorder} sub={`down to their last carton or out${onOrderCount ? ` · +${onOrderCount} on order` : ""}`} tone={reorder > 0 ? "alert" : undefined} />
      </StatTiles>
      {totalAll === 0 ? (
        <div className="empty">No products yet.</div>
      ) : (
        <div id="viewroot">
        <DataTable kind="list" id="invlist" wrapClassName="invwrap" className="invtable qvrows">
            <thead><tr>{th("Product", "name")}{th("In stock", "cartons", "num")}<th>Status</th><th className="num"><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {products.map((p) => {
                const lv = levels.get(p.id);
                const n = lv?.cartons_on_hand ?? 0;
                const flag = lv?.stock_status === "reorder" || lv?.stock_status === "out";
                return (
                  <tr key={p.id} className={flag ? "flag" : undefined} data-qv={p.id} tabIndex={0} aria-label={`Preview ${p.name}`} {...searchAttrs(searchText(p.name, p.sku), q)}>
                    <td><div className="who">{images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={p.name} />}<span><b><Link href={`/catalogue/${p.id}`} className="rowlink">{p.name}</Link></b><span className="mono muted small">{p.sku}</span></span></div></td>
                    <td className="num"><div data-qv-ignore><CartonCount productId={p.id} productName={p.name} cartons={n} hasHistory={!!lv && lv.stock_status !== "none"} /></div></td>
                    <td>
                      {!lv || lv.stock_status === "none" ? <Chip>No stock recorded</Chip>
                        : lv.stock_status === "out" ? (isCovered(oo.covered.get(p.id)) ? <OnOrderChip o={oo.covered.get(p.id)!} out /> : <Chip tone="bad">Out of stock · reorder</Chip>)
                        : lv.stock_status === "reorder" ? (isCovered(oo.covered.get(p.id)) ? <OnOrderChip o={oo.covered.get(p.id)!} /> : <Chip tone="bad">Reorder</Chip>)
                        : <Chip tone="good">In stock</Chip>}
                    </td>
                    <td className="num">
                      <span className="rowacts">
                        <BreakCarton productId={p.id} productName={p.name} cartons={n} />
                        <RowMenu label={`More actions for ${p.name}`} items={[{ label: "Edit product", href: `/catalogue/${p.id}/edit` }, { label: "New order", href: `/orders/new?product=${p.id}` }, { label: "View details", href: `/catalogue/${p.id}` }]} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
          {/* Shown instead of the table while a product is open on a wide screen (decision 264): compact preview rows. */}
          <div className="qvlist" aria-label="Products">
            {products.map((p) => {
              const lv = levels.get(p.id);
              const low = lv?.stock_status === "reorder" || lv?.stock_status === "out";
              const on = oo.covered.get(p.id);
              return (
                <div key={p.id} className="qvitem" data-qv={p.id} tabIndex={0} aria-label={`Preview ${p.name}`} {...searchAttrs(searchText(p.name, p.sku), q)}>
                  {images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={p.name} />}
                  <span className="qvtext"><ClampName name={p.name} />
                    <span className="qvsub"><span className="mono muted small">{p.sku} · <span className={low ? "qvlow" : undefined}>{lv?.cartons_on_hand ?? 0} on hand</span></span>{low && lv ? (isCovered(on) ? <OnOrderChip o={on} out={lv.stock_status === "out"} bare /> : <Chip tone="bad">{lv.stock_status === "out" ? "Out of stock · reorder" : "Reorder"}</Chip>) : null}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {totalAll > 0 && products.length === 0 && <div className="empty">{q.trim() ? `No products match “${q.trim()}”.` : "No products with this stock status."}</div>}
      <div className="empty" data-live-empty data-hide />
      {totalAll > 0 && <Pagination base="/inventory" params={{ ...keep, ...sortParams(sort) }} page={pageNo} pageSize={pageSize} total={matching} noun="products" info={false} />}
      <InventoryQuickView version={products.map((p) => `${levels.get(p.id)?.cartons_on_hand ?? 0}${levels.get(p.id)?.stock_status ?? ""}`).join()} />
    </div>
  );
}

export default timedPage("inventory on hand", InventoryPage);
