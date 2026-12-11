import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; contact_name: string | null; email: string | null; phone: string | null; archived_at: string | null };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const { archived } = await searchParams;
  const showArchived = archived === "1";
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, archived_at").eq("workspace_id", workspace.id).order("name").limit(500);
  if (error) throw new Error(`Could not load suppliers: ${error.message}`);
  const all = (data ?? []) as Row[];
  const rows = all.filter((s) => (showArchived ? true : !s.archived_at));

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Suppliers</h1>
          <p className="muted">{all.filter((s) => !s.archived_at).length} active</p>
        </div>
        <Link className="btn primary" href="/suppliers/new">New supplier</Link>
      </div>
      <div className="chips" role="group" aria-label="Archived suppliers">
        <Link className={`chip${!showArchived ? " on" : ""}`} href="/suppliers">Active</Link>
        <Link className={`chip${showArchived ? " on" : ""}`} href="/suppliers?archived=1">Include archived</Link>
      </div>
      {rows.length === 0 ? <div className="empty">No suppliers yet.</div> : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Supplier</th><th>Contact</th><th>Email</th><th>Phone</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/suppliers/${s.id}`}><b>{s.name}</b></Link>{s.archived_at && <span className="tag" style={{ marginLeft: 8 }}>Archived</span>}</td>
                  <td>{s.contact_name ?? "—"}</td>
                  <td>{s.email ?? "—"}</td>
                  <td>{s.phone ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
