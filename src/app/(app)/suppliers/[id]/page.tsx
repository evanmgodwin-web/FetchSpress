import Link from "next/link";
import { notFound } from "next/navigation";
import { SupplierForm, type SupplierValues } from "@/components/SupplierForm";
import { UUID_RE } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";
import { saveSupplier, setSupplierArchived } from "../actions";

export const dynamic = "force-dynamic";

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, whatsapp, address, notes, archived_at").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  const supplier = data as (SupplierValues & { id: string; name: string; archived_at: string | null }) | null;
  if (!supplier) notFound();
  const { count } = await supabase.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("supplier_id", id);

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{supplier.name}{supplier.archived_at && <span className="tag" style={{ marginLeft: 10 }}>Archived</span>}</h1>
          <p className="muted">{count ?? 0} order{count === 1 ? "" : "s"} with this supplier</p>
        </div>
        <Link className="btn" href="/suppliers">Back to suppliers</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow stack">
        <SupplierForm action={saveSupplier} supplier={supplier} submitLabel="Save changes" />
        <hr />
        <form action={setSupplierArchived} className="row spread">
          <input type="hidden" name="id" value={supplier.id} />
          <input type="hidden" name="archive" value={supplier.archived_at ? "0" : "1"} />
          <span className="muted small">{supplier.archived_at ? "Archived suppliers cannot be chosen for new prices." : "Archiving hides the supplier but keeps all order history."}</span>
          <button type="submit">{supplier.archived_at ? "Restore supplier" : "Archive supplier"}</button>
        </form>
      </div>
    </>
  );
}
