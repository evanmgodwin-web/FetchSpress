import Link from "next/link";
import { Chip } from "@/components/Chip";
import { notFound } from "next/navigation";
import { ImageUpload } from "@/components/ImageUpload";
import { ActionForm } from "@/components/ActionForm";
import { SupplierForm, type SupplierValues } from "@/components/SupplierForm";
import { UUID_RE, money } from "@/lib/format";
import { supplierPhotoUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";
import { setSupplierPhoto } from "../photo-actions";

export const dynamic = "force-dynamic";

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, whatsapp, address, notes, archived_at, contact_photo_file_id").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  const supplier = data as (SupplierValues & { id: string; name: string; archived_at: string | null; contact_photo_file_id: string | null }) | null;
  if (!supplier) notFound();
  const photoUrl = (await supplierPhotoUrls(supabase, workspace.id, [{ id: supplier.id, contact_photo_file_id: supplier.contact_photo_file_id }])).get(supplier.id) ?? null;
  const [{ count }, spendRes] = await Promise.all([
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("supplier_id", id),
    supabase.rpc("supplier_spend", { p_workspace: workspace.id, p_supplier_ids: [id] }),
  ]);
  const spent = spendRes.error ? null : Number(((spendRes.data ?? []) as { spend: number | string }[])[0]?.spend ?? 0);

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{supplier.name}{supplier.archived_at && <Chip style={{ marginLeft: 10 }}>Archived</Chip>}</h1>
          <p className="muted">{count ?? 0} order{count === 1 ? "" : "s"} with this supplier{spent !== null && <> · <span data-tip="Everything paid to this supplier so far: deposits, balances and shipping. Voided payments are left out." tabIndex={0}>{money(spent, workspace.currency)} total spend</span></>}</p>
        </div>
        <Link className="btn" href="/suppliers">Back to suppliers</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="card phero narrow" style={{ marginBottom: 16 }}>
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt={`Contact photo for ${supplier.name}`} />
        ) : (
          <div className="noimg"><span>No contact photo yet. A photo of the person or their business card helps at the dock.</span></div>
        )}
        <div className="row pheroctl">
          <ImageUpload allowPaste workspaceId={workspace.id} onUploaded={setSupplierPhoto.bind(null, id)} label={photoUrl ? "Replace photo" : "Add photo"} />
          {photoUrl && <ActionForm name="suppliers.removePhoto" success="Photo removed"><input type="hidden" name="id" value={id} /><button type="submit" className="linkbtn">Remove</button></ActionForm>}
        </div>
      </section>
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
