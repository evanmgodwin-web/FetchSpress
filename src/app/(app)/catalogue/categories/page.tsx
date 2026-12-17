import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Sortable } from "@/components/Sortable";
import { allRows } from "@/lib/pagedProducts";
import { requireWorkspace } from "@/lib/workspace";
import { reorderCategories, reorderSubcategories } from "./actions";

export const dynamic = "force-dynamic";

type Category = { id: string; name: string };
type Subcategory = { id: string; name: string; category_id: string };

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const [categoriesRes, subcategoriesRes, productsRes] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", workspace.id).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", workspace.id).order("sort_order"),
    allRows<{ product_id: string; category_id: string; subcategory_id: string | null }>(supabase, "product_categories", workspace.id, "product_id, category_id, subcategory_id"),
  ]);
  const categories = (categoriesRes.data ?? []) as Category[];
  const subcategories = (subcategoriesRes.data ?? []) as Subcategory[];
  const byCategory = new Map<string, number>();
  const bySubcategory = new Map<string, number>();
  // A product in two subcategories of one category counts once for that category (decision 156).
  const seenCategory = new Set<string>();
  for (const p of productsRes ?? []) {
    if (!seenCategory.has(`${p.product_id}:${p.category_id}`)) { seenCategory.add(`${p.product_id}:${p.category_id}`); byCategory.set(p.category_id, (byCategory.get(p.category_id) ?? 0) + 1); }
    if (p.subcategory_id) bySubcategory.set(p.subcategory_id, (bySubcategory.get(p.subcategory_id) ?? 0) + 1);
  }
  const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w === "category" ? "categories" : w === "subcategory" ? "subcategories" : w + "s"}`;

  return (
    <>
      <div className="pagehead">
        <div>
          <Link href="/catalogue" className="muted small">← Catalogue</Link>
          <h1>Categories and subcategories</h1>
          <p className="muted">{plural(categories.length, "category")} and {plural(subcategories.length, "subcategory")} in {workspace.name}. A subcategory belongs to one category, such as Nintendo → Switch.</p>
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {ok && <p className="okmsg" role="status">{ok}</p>}

      <section className="card narrow" style={{ marginBottom: 16 }}>
        <header><h3>Add a category</h3></header>
        <ActionForm name="categories.addCategory" success="Category added" reset guard className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <input name="name" placeholder="Category name, e.g. Nintendo" aria-label="Category name" required style={{ flex: "1 1 220px" }} />
          <button type="submit" className="primary">Add category</button>
        </ActionForm>
      </section>

      {categories.length === 0 && <p className="muted">No categories yet. Add one above, then add its subcategories.</p>}
      {categories.length > 1 && <p className="muted small" style={{ margin: "0 0 10px" }}>Drag the grip (⠿) or use the arrows to change the order. It is the order shown when you pick a category on a product.</p>}
      <Sortable className="stack" onSave={reorderCategories} items={
        categories.map((b) => {
          const mine = subcategories.filter((s) => s.category_id === b.id);
          const used = byCategory.get(b.id) ?? 0;
          const blocker = used > 0 ? `Used by ${plural(used, "product")}` : mine.length > 0 ? "Has subcategories" : "";
          const node = (
            <section className="card">
              <header style={{ gap: 8, flexWrap: "wrap" }}>
                <ActionForm name="categories.renameCategory" success="Category renamed" guard className="row" style={{ gap: 8, flex: "1 1 260px" }}>
                  <input type="hidden" name="id" value={b.id} />
                  <input name="name" defaultValue={b.name} aria-label={`Name of category ${b.name}`} required style={{ flex: 1, fontWeight: 700 }} />
                  <button type="submit">Save</button>
                </ActionForm>
                <span className="muted small">{plural(used, "product")} · {plural(mine.length, "subcategory")}</span>
              </header>

              {mine.length === 0 ? <ul className="doclist"><li className="muted small">No subcategories yet.</li></ul> : (
                <Sortable list className="doclist" onSave={reorderSubcategories.bind(null, b.id)} items={mine.map((s) => {
                  const n = bySubcategory.get(s.id) ?? 0;
                  return { id: s.id, label: s.name, node: (
                    <>
                      <ActionForm name="categories.renameSubcategory" success="Subcategory renamed" guard className="row" style={{ gap: 8, flex: "1 1 240px" }}>
                        <input type="hidden" name="id" value={s.id} />
                        <input name="name" defaultValue={s.name} aria-label={`Name of subcategory ${s.name}`} required style={{ flex: 1 }} />
                        <button type="submit">Save</button>
                      </ActionForm>
                      <span className="row" style={{ gap: 10, alignItems: "center" }}>
                        <span className="muted small">{plural(n, "product")}</span>
                        {n > 0 ? <span className="muted small">In use</span> : (
                          <details className="rmconfirm">
                            <summary className="linkbtn">Delete</summary>
                            <ActionForm name="categories.deleteSubcategory" success="Subcategory deleted">
                              <input type="hidden" name="id" value={s.id} />
                              <p className="small" style={{ margin: "6px 0" }}>Delete subcategory {s.name}?</p>
                              <button type="submit" className="primary">Yes, delete</button>
                            </ActionForm>
                          </details>
                        )}
                      </span>
                    </>
                  ) };
                })} />
              )}

              <ActionForm name="categories.addSubcategory" success="Subcategory added" reset guard className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <input type="hidden" name="category_id" value={b.id} />
                <input name="name" placeholder={`Add a subcategory for ${b.name}`} aria-label={`New subcategory for ${b.name}`} required style={{ flex: "1 1 200px" }} />
                <button type="submit">Add subcategory</button>
              </ActionForm>

              <div style={{ marginTop: 12 }}>
                {blocker ? <span className="muted small">{blocker}, so this category cannot be deleted.</span> : (
                  <details className="rmconfirm">
                    <summary className="linkbtn">Delete category</summary>
                    <ActionForm name="categories.deleteCategory" success="Category deleted">
                      <input type="hidden" name="id" value={b.id} />
                      <p className="small" style={{ margin: "6px 0" }}>Delete category {b.name}?</p>
                      <button type="submit" className="primary">Yes, delete</button>
                    </ActionForm>
                  </details>
                )}
              </div>
            </section>
          );
          return { id: b.id, label: b.name, node };
        })
      } />
    </>
  );
}
