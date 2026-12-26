import { loadMemberships } from "@/lib/productMemberships";
import { describe, type Named, type SubNamed } from "@/lib/memberships";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Avatar } from "@/components/Avatar";
import { ImageUpload } from "@/components/ImageUpload";
import { productImageUrls } from "@/lib/thumbs";
import { setProductImage } from "../../image-actions";
import { notFound } from "next/navigation";
import { ProductForm, type ProductValues } from "@/components/ProductForm";
import { UUID_RE } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";
import { saveProduct } from "../../actions";

export const dynamic = "force-dynamic";

export default async function EditProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const [productRes, categoriesRes, subcategoriesRes] = await Promise.all([
    supabase.from("products").select("id, name, sku, gtin, msrp, length_value, width_value, height_value, dimension_unit, notes, primary_image_file_id").eq("workspace_id", ws).eq("id", id).maybeSingle(),
    supabase.from("categories").select("id, name").eq("workspace_id", ws).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", ws).order("sort_order"),
  ]);
  const product = productRes.data as (ProductValues & { id: string; name: string }) | null;
  if (!product) notFound();
  const imageId = (productRes.data as { primary_image_file_id: string | null }).primary_image_file_id;
  const imageUrl = (await productImageUrls(supabase, ws, [{ id, primary_image_file_id: imageId }], "large")).get(id);
  const mine = (await loadMemberships(supabase, ws, [id])).get(id) ?? [];
  const memberships = describe(mine, (categoriesRes.data ?? []) as Named[], (subcategoriesRes.data ?? []) as SubNamed[]).map((d) => d.key);
  return (
    <>
      <div className="pagehead">
        <div><h1>Edit {product.name}</h1></div>
        <Link className="btn" href={`/catalogue/${id}`}>Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="card editimage" style={{ maxWidth: 640 }} aria-label="Product image">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {imageUrl ? <img src={imageUrl} alt={product.name} /> : <Avatar name={product.name} />}
        <div className="row">
          <ImageUpload allowPaste workspaceId={ws} onUploaded={setProductImage.bind(null, id)} label={imageUrl ? "Replace image" : "Add image"} />
          {imageUrl && <ActionForm name="catalogue.removeImage" success="Image removed"><input type="hidden" name="id" value={id} /><button type="submit" className="linkbtn">Remove</button></ActionForm>}
        </div>
      </section>
      <section className="card" style={{ maxWidth: 640 }}>
        <ProductForm action={saveProduct} product={product} categories={(categoriesRes.data ?? []) as { id: string; name: string }[]} subcategories={(subcategoriesRes.data ?? []) as { id: string; name: string; category_id: string }[]} memberships={memberships} submitLabel="Save changes" />
      </section>
    </>
  );
}
