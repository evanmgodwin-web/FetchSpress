import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { addBrand, addSystem, deleteBrand, deleteSystem, renameBrand, renameSystem } from "./actions";

export const dynamic = "force-dynamic";

type Brand = { id: string; name: string };
type System = { id: string; name: string; brand_id: string };

export default async function BrandsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const [brandsRes, systemsRes, productsRes] = await Promise.all([
    supabase.from("brands").select("id, name").eq("workspace_id", workspace.id).order("name"),
    supabase.from("systems").select("id, name, brand_id").eq("workspace_id", workspace.id).order("name"),
    supabase.from("products").select("brand_id, system_id").eq("workspace_id", workspace.id).limit(5000),
  ]);
  const brands = (brandsRes.data ?? []) as Brand[];
  const systems = (systemsRes.data ?? []) as System[];
  const byBrand = new Map<string, number>();
  const bySystem = new Map<string, number>();
  for (const p of (productsRes.data ?? []) as { brand_id: string | null; system_id: string | null }[]) {
    if (p.brand_id) byBrand.set(p.brand_id, (byBrand.get(p.brand_id) ?? 0) + 1);
    if (p.system_id) bySystem.set(p.system_id, (bySystem.get(p.system_id) ?? 0) + 1);
  }
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  return (
    <>
      <div className="pagehead">
        <div>
          <Link href="/catalogue" className="muted small">← Catalogue</Link>
          <h1>Brands and systems</h1>
          <p className="muted">{plural(brands.length, "brand")} and {plural(systems.length, "system")} in {workspace.name}. A system belongs to one brand, such as Nintendo → Switch.</p>
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {ok && <p className="okmsg" role="status">{ok}</p>}

      <section className="card narrow" style={{ marginBottom: 16 }}>
        <header><h3>Add a brand</h3></header>
        <form action={addBrand} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <input name="name" placeholder="Brand name, e.g. Nintendo" aria-label="Brand name" required style={{ flex: "1 1 220px" }} />
          <button type="submit" className="primary">Add brand</button>
        </form>
      </section>

      <div className="stack">
        {brands.length === 0 && <p className="muted">No brands yet. Add one above, then add its systems.</p>}
        {brands.map((b) => {
          const mine = systems.filter((s) => s.brand_id === b.id);
          const used = byBrand.get(b.id) ?? 0;
          const blocker = used > 0 ? `Used by ${plural(used, "product")}` : mine.length > 0 ? "Has systems" : "";
          return (
            <section key={b.id} className="card">
              <header style={{ gap: 8, flexWrap: "wrap" }}>
                <form action={renameBrand} className="row" style={{ gap: 8, flex: "1 1 260px" }}>
                  <input type="hidden" name="id" value={b.id} />
                  <input name="name" defaultValue={b.name} aria-label={`Name of brand ${b.name}`} required style={{ flex: 1, fontWeight: 700 }} />
                  <button type="submit">Save</button>
                </form>
                <span className="muted small">{plural(used, "product")} · {plural(mine.length, "system")}</span>
              </header>

              <ul className="doclist">
                {mine.map((s) => {
                  const n = bySystem.get(s.id) ?? 0;
                  return (
                    <li key={s.id} style={{ alignItems: "flex-start" }}>
                      <form action={renameSystem} className="row" style={{ gap: 8, flex: "1 1 240px" }}>
                        <input type="hidden" name="id" value={s.id} />
                        <input name="name" defaultValue={s.name} aria-label={`Name of system ${s.name}`} required style={{ flex: 1 }} />
                        <button type="submit">Save</button>
                      </form>
                      <span className="row" style={{ gap: 10, alignItems: "center" }}>
                        <span className="muted small">{plural(n, "product")}</span>
                        {n > 0 ? <span className="muted small">In use</span> : (
                          <details className="rmconfirm">
                            <summary className="linkbtn">Delete</summary>
                            <form action={deleteSystem}>
                              <input type="hidden" name="id" value={s.id} />
                              <p className="small" style={{ margin: "6px 0" }}>Delete system {s.name}?</p>
                              <button type="submit" className="primary">Yes, delete</button>
                            </form>
                          </details>
                        )}
                      </span>
                    </li>
                  );
                })}
                {mine.length === 0 && <li className="muted small">No systems yet.</li>}
              </ul>

              <form action={addSystem} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <input type="hidden" name="brand_id" value={b.id} />
                <input name="name" placeholder={`Add a system for ${b.name}`} aria-label={`New system for ${b.name}`} required style={{ flex: "1 1 200px" }} />
                <button type="submit">Add system</button>
              </form>

              <div style={{ marginTop: 12 }}>
                {blocker ? <span className="muted small">{blocker}, so this brand cannot be deleted.</span> : (
                  <details className="rmconfirm">
                    <summary className="linkbtn">Delete brand</summary>
                    <form action={deleteBrand}>
                      <input type="hidden" name="id" value={b.id} />
                      <p className="small" style={{ margin: "6px 0" }}>Delete brand {b.name}?</p>
                      <button type="submit" className="primary">Yes, delete</button>
                    </form>
                  </details>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
