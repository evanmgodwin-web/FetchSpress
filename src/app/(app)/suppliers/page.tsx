import Link from "next/link";
import { LiveSearch } from "@/components/LiveSearch";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { Avatar } from "@/components/Avatar";
import { supplierPhotoUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; contact_name: string | null; email: string | null; phone: string | null; archived_at: string | null; contact_photo_file_id: string | null };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ archived?: string; q?: string }> }) {
  const { archived, q = "" } = await searchParams;
  const showArchived = archived === "1";
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, archived_at, contact_photo_file_id").eq("workspace_id", workspace.id).order("name").limit(500);
  if (error) throw new Error(`Could not load suppliers: ${error.message}`);
  const [ordersRes, pricesRes] = await Promise.all([
    supabase.from("orders").select("supplier_id").eq("workspace_id", workspace.id).limit(5000),
    supabase.from("supplier_products").select("supplier_id").eq("workspace_id", workspace.id).is("archived_at", null).limit(5000),
  ]);
  const tally = (rows: { supplier_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.supplier_id, (m.get(r.supplier_id) ?? 0) + 1);
    return m;
  };
  const orderCount = tally(ordersRes.data as { supplier_id: string }[] | null);
  const productCount = tally(pricesRes.data as { supplier_id: string }[] | null);
  const all = (data ?? []) as Row[];
  const photos = await supplierPhotoUrls(supabase, workspace.id, all);
  const rows = all.filter((s) => (showArchived ? true : !s.archived_at));

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Suppliers</h1>
          <p className="muted">{all.filter((s) => !s.archived_at).length} active</p>
        </div>
        <div className="row">
          <LiveSearch initial={q} placeholder="Search name, contact, email or phone" label="Search suppliers" emptyText="No suppliers match" />
          <Link className="btn primary" href="/suppliers/new">New supplier</Link>
        </div>
      </div>
      <div className="chips scroll" role="group" aria-label="Archived suppliers">
        <Link className={`chip${!showArchived ? " on" : ""}`} href="/suppliers" data-keep-q>Active</Link>
        <Link className={`chip${showArchived ? " on" : ""}`} href="/suppliers?archived=1" data-keep-q>Include archived</Link>
      </div>
      {rows.length === 0 ? <div className="empty">No suppliers yet.</div> : (
        <div className="cardgrid">
          {rows.map((s) => (
            <Link key={s.id} className="scard" href={`/suppliers/${s.id}`} {...searchAttrs(searchText(s.name, s.contact_name, s.email, s.phone), q)}>
              <div className="ptop">
                {photos.get(s.id) ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photos.get(s.id)} alt="" loading="lazy" decoding="async" /> : <Avatar name={s.name} round />}
                <div className="pname"><b>{s.name}</b><span className="small muted">{s.contact_name ?? "No contact yet"}</span></div>
                {s.archived_at && <span className="pill s-archived">Archived</span>}
              </div>
              <div className="ostats">
                <div><span>Phone</span><b className="mono">{s.phone ?? "—"}</b></div>
                <div><span>Orders</span><b>{orderCount.get(s.id) ?? 0}</b></div>
                <div><span>Products</span><b>{productCount.get(s.id) ?? 0}</b></div>
              </div>
            </Link>
          ))}
        </div>
      )}
      <div className="empty" data-live-empty data-hide />
    </>
  );
}
