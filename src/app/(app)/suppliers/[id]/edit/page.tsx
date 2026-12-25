import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { SupplierForm, type SupplierValues } from "@/components/SupplierForm";
import { UUID_RE } from "@/lib/format";
import { ImageUpload } from "@/components/ImageUpload";
import { Avatar } from "@/components/Avatar";
import { supplierPhotoUrls } from "@/lib/thumbs";
import { setSupplierPhoto } from "../../photo-actions";
import { loadShippingSettings } from "@/lib/orderData";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export default async function EditSupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, whatsapp, address, notes, default_production_days, archived_at, contact_photo_file_id").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  const supplier = data as (SupplierValues & { id: string; name: string; archived_at: string | null; contact_photo_file_id: string | null }) | null;
  if (!supplier) notFound();
  const shipping = (await loadShippingSettings(supabase, workspace.id)).find((s) => s.id === id);
  const photoUrl = (await supplierPhotoUrls(supabase, workspace.id, [{ id: supplier.id, contact_photo_file_id: supplier.contact_photo_file_id }])).get(supplier.id) ?? null;
  return (
    <>
      <div className="pagehead">
        <div><h1>Edit {supplier.name}</h1></div>
        <Link className="btn" href={`/suppliers/${id}`}>Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow stack">
        <div className="row">
          {photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img className="thumb round" src={photoUrl} alt={`Contact photo for ${supplier.name}`} /> : <Avatar name={supplier.name} round />}
          <ImageUpload allowPaste workspaceId={workspace.id} onUploaded={setSupplierPhoto.bind(null, id)} label={photoUrl ? "Replace photo" : "Add photo"} />
          {photoUrl && <ActionForm name="suppliers.removePhoto" success="Photo removed"><input type="hidden" name="id" value={id} /><button type="submit" className="linkbtn">Remove photo</button></ActionForm>}
        </div>
        <hr />
        <SupplierForm name="suppliers.saveSupplier" supplier={{ ...supplier, default_ship_days: shipping?.default_ship_days ?? null, use_actual_shipping: shipping?.use_actual_shipping ?? true }} submitLabel="Save changes" />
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
