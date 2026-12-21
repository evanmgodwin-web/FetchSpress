import Link from "next/link";
import { ProductForm, type CopyFrom } from "@/components/ProductForm";
import { requireWorkspace } from "@/lib/workspace";
import { UUID_RE } from "@/lib/format";
import { parseCopy } from "@/lib/duplicateProduct";
import { keyOf } from "@/lib/memberships";
import { loadMemberships } from "@/lib/productMemberships";
import { saveProduct } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ error?: string; from?: string; copy?: string }> }) {
  const { error, from, copy } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const [categoriesRes, subcategoriesRes] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", workspace.id).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", workspace.id).order("sort_order"),
  ]);

  // Duplicating a product (decision 168): fill the form with what the person chose to copy. SKU and barcode are never copied.
  const picks = parseCopy(copy);
  type Source = { name: string; msrp: number | string | null; primary_image_file_id: string | null };
  let source: Source | null = null;
  let memberships: string[] | undefined;
  let copyFrom: CopyFrom | undefined;
  if (from && UUID_RE.test(from)) {
    const res = await supabase.from("products").select("name, msrp, primary_image_file_id").eq("workspace_id", workspace.id).eq("id", from).maybeSingle();
    source = (res.data ?? null) as Source | null;
  }
  if (from && source) {
    copyFrom = { id: from, name: source.name, suppliers: [] };
    if (picks.categories) memberships = ((await loadMemberships(supabase, workspace.id, [from])).get(from) ?? []).map(keyOf);
    if (picks.suppliers) {
      const prices = await supabase.from("supplier_products").select("supplier_id, current_unit_cost").eq("workspace_id", workspace.id).eq("product_id", from).is("archived_at", null).order("created_at");
      const rows = (prices.error ? [] : (prices.data ?? [])) as { supplier_id: string; current_unit_cost: number | string }[];
      const names = rows.length ? ((await supabase.from("suppliers").select("id, name").eq("workspace_id", workspace.id).in("id", rows.map((r) => r.supplier_id))).data ?? []) as { id: string; name: string }[] : [];
      copyFrom.suppliers = rows.map((r) => ({ name: names.find((n) => n.id === r.supplier_id)?.name ?? "Supplier", cost: Number(r.current_unit_cost) }));
    }
    if (picks.image && source.primary_image_file_id) {
      const f = await supabase.from("files").select("storage_path, original_name").eq("workspace_id", workspace.id).eq("id", source.primary_image_file_id).maybeSingle();
      const file = f.data as { storage_path: string; original_name: string } | null;
      if (file) {
        const signed = await supabase.storage.from("workspace-files").createSignedUrl(file.storage_path, 600);
        if (signed.data?.signedUrl) { copyFrom.imageUrl = signed.data.signedUrl; copyFrom.imageName = file.original_name; }
      }
    }
  }
  return (
    <>
      <div className="pagehead">
        <div><h1>New product</h1>{copyFrom && <p className="muted">Copied from {copyFrom.name}. Enter a new SKU; change anything else you like.</p>}</div>
        <Link className="btn" href={copyFrom ? `/catalogue/${copyFrom.id}` : "/catalogue"}>Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow">
        <ProductForm action={saveProduct} product={source ? { name: picks.name ? source.name : "", msrp: picks.msrp ? source.msrp : null } : undefined} memberships={memberships} copyFrom={copyFrom} categories={(categoriesRes.data ?? []) as { id: string; name: string }[]} subcategories={(subcategoriesRes.data ?? []) as { id: string; name: string; category_id: string }[]} submitLabel="Create product" workspaceId={workspace.id} />
      </div>
    </>
  );
}
