import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { SupplierForm, type SupplierValues } from "@/components/SupplierForm";
import { UUID_RE } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export default async function EditSupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, whatsapp, address, notes, default_production_days, archived_at").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  const supplier = data as (SupplierValues & { id: string; name: string; archived_at: string | null }) | null;
  if (!supplier) notFound();
  return (
    <>
      <div className="pagehead">
        <div><h1>Edit {supplier.name}</h1></div>
        <Link className="btn" href={`/suppliers/${id}`}>Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow stack">
        <SupplierForm name="suppliers.saveSupplier" supplier={supplier} submitLabel="Save changes" />
        <hr />
        <ActionForm name="suppliers.setSupplierArchived" success="Saved" className="row spread">
          <input type="hidden" name="id" value={supplier.id} />
          <input type="hidden" name="archive" value={supplier.archived_at ? "0" : "1"} />
          <span className="muted small">{supplier.archived_at ? "Archived suppliers cannot be chosen for new prices." : "Archiving hides the supplier but keeps all order history."}</span>
          <button type="submit">{supplier.archived_at ? "Restore supplier" : "Archive supplier"}</button>
        </ActionForm>
      </div>
    </>
  );
}
