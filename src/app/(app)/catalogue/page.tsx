import Link from "next/link";
import { ImportUndoBanner } from "@/components/ImportUndoBanner";
import { Avatar, productPalette } from "@/components/Avatar";
import { LiveSearch } from "@/components/LiveSearch";
import { ProductQuickView } from "@/components/ProductQuickView";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { productImageUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";

type Product = { id: string; name: string; sku: string; gtin: string | null; msrp: number | null; category_id: string | null; subcategory_id: string | null; primary_image_file_id: string | null };
type Level = { product_id: string; cartons_on_hand: number; needs_reorder: boolean; stock_status: "none" | "out" | "reorder" | "ok" };

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

function StockTag({ lv }: { lv: Level | undefined }) {
  if (!lv) return null;
  if (lv.stock_status === "none") return <span className="tag">No stock recorded</span>;
  if (lv.stock_status === "out") return <span className="tag late">Out of stock · reorder</span>;
  if (lv.stock_status === "reorder") return <span className="tag late">Reorder · 1 carton left</span>;
  return <span className="tag ok">In stock</span>;
}

export default async function CataloguePage({ searchParams }: { searchParams: Promise<{ q?: string; view?: string }> }) {
  const { q = "", view } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();

  const [productsRes, categoriesRes, subcategoriesRes, levelsRes] = await Promise.all([
    supabase.from("products").select("id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id").eq("workspace_id", workspace.id).order("name").limit(1000),
    supabase.from("categories").select("id, name").eq("workspace_id", workspace.id),
    supabase.from("subcategories").select("id, name").eq("workspace_id", workspace.id),
    supabase.from("inventory_levels").select("product_id, cartons_on_hand, needs_reorder, stock_status").eq("workspace_id", workspace.id),
  ]);
  if (productsRes.error) throw new Error(`Could not load products: ${productsRes.error.message}`);

  const categories = new Map<string, string>((categoriesRes.data ?? []).map((b): [string, string] => [b.id as string, b.name as string]));
  const subcategories = new Map<string, string>((subcategoriesRes.data ?? []).map((s): [string, string] => [s.id as string, s.name as string]));
  // inventory_levels comes from the inventory migration; if it is not applied yet the column just shows a dash.
  const levelRows: Level[] = levelsRes.error ? [] : ((levelsRes.data ?? []) as Level[]);
  const levels = new Map<string, Level>(levelRows.map((l): [string, Level] => [l.product_id, l]));

  const all = (productsRes.data ?? []) as Product[];
  const products = all; // the search box filters the list as you type (decision 88)
  const hay = (p: Product) => searchText(p.name, p.sku, p.gtin, p.category_id ? categories.get(p.category_id) : null, p.subcategory_id ? subcategories.get(p.subcategory_id) : null);
  const images = await productImageUrls(supabase, workspace.id, products);
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.currency });

  return (
    <>
      <ImportUndoBanner workspaceId={workspace.id} />
      <div className="pagehead">
        <div>
          <h1>Catalogue</h1>
          <p className="muted">
            {all.length} product{all.length === 1 ? "" : "s"} in {workspace.name}
          </p>
        </div>
        <div className="row">
          <Link href="/catalogue/categories" className="btn">Categories &amp; subcategories</Link>
          <Link href="/catalogue/import" className="btn">Import</Link>
          <div className="seg hide-m" role="group" aria-label="Layout">
            <Link data-keep-q href={q ? `/catalogue?q=${encodeURIComponent(q)}` : "/catalogue"} className={view === "cards" ? undefined : "on"}>Table</Link>
            <Link data-keep-q href={`/catalogue?${q ? `q=${encodeURIComponent(q)}&` : ""}view=cards`} className={view === "cards" ? "on" : undefined}>Cards</Link>
          </div>
          <Link className="btn primary" href="/catalogue/new">New product</Link>
        </div>
        <LiveSearch initial={q} placeholder="Search name, SKU, barcode or category" label="Search products" emptyText="No products match" />
      </div>

      {all.length === 0 ? (
        <div className="empty">No products yet. Use New product to add your first one. The Shopify import comes in a later slice.</div>
      ) : (
        <div className={view === "cards" ? "cardsview" : undefined}>
          <div className="otablewrap">
            <table className="otable qvtable">
              <thead>
                <tr><th>Product</th><th>Category · Subcategory</th><th className="num">MSRP</th><th className="num">Cartons on hand</th><th>Stock</th><th><span className="sr">Open</span></th></tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const lv = levels.get(p.id);
                  return (
                    <tr key={p.id} className={lv && (lv.stock_status === "reorder" || lv.stock_status === "out") ? "flag" : undefined} data-qv={p.id} tabIndex={0} aria-label={`Quick view of ${p.name}`} {...searchAttrs(hay(p), q)}>
                      <td className="sup">
                        <div className="who">{images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb" src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={p.name} />}<span><Link className="rowlink" href={`/catalogue/${p.id}`}><b>{p.name}</b></Link><span className="mono muted small">{p.sku}</span></span></div>
                      </td>
                      <td className="sup">
                        {p.category_id ? categories.get(p.category_id) ?? "—" : "—"}
                        {p.subcategory_id && <span className="muted small"> · {subcategories.get(p.subcategory_id)}</span>}
                      </td>
                      <td className="num">{p.msrp == null ? "—" : money.format(Number(p.msrp))}</td>
                      <td className="num">{lv ? lv.cartons_on_hand : "—"}</td>
                      <td><StockTag lv={lv} /></td>
                      <td className="num"><Link className="pcardopen" href={`/catalogue/${p.id}`} title={`Open the full page for ${p.name}`}>Details ›</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="cardgrid pgrid ocards">
            {products.map((p) => {
              const lv = levels.get(p.id);
              const [bg, fg] = productPalette(p.name);
              return (
                <div key={p.id} className="pcard" data-qv={p.id} tabIndex={0} aria-label={`Quick view of ${p.name}`} {...searchAttrs(hay(p), q)}>
                  <div className="pimg" style={{ background: bg, color: fg }}>{images.get(p.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={images.get(p.id)} alt="" loading="lazy" decoding="async" /> : <span className="ph">{(p.name.match(/[A-Za-z0-9]/) ?? ["?"])[0].toUpperCase()}</span>}</div>
                  <div className="pbody">
                    <div className="pname"><b title={p.name}>{p.name}</b><span className="mono muted small">{p.sku}{p.gtin ? ` · ${p.gtin}` : ""}</span></div>
                    <div className="tags">
                      {p.category_id && <span className="tag">{categories.get(p.category_id) ?? ""}</span>}
                      {p.subcategory_id && <span className="tag">{subcategories.get(p.subcategory_id) ?? ""}</span>}
                      {!p.category_id && <span className="tag">No category</span>}
                      <StockTag lv={lv} />
                    </div>
                    <div className="pfoot"><div><span>MSRP</span><b>{p.msrp == null ? "—" : money.format(Number(p.msrp))}</b></div><div><span>Cartons</span><b>{lv ? lv.cartons_on_hand : "—"}</b></div></div>
                    <div style={{ display: "flex" }}><Link className="pcardopen" href={`/catalogue/${p.id}`} title={`Open the full page for ${p.name}`}>Details ›</Link></div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="empty" data-live-empty data-hide />
      <ProductQuickView />
    </>
  );
}
