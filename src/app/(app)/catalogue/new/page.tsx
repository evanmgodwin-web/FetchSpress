import Link from "next/link";
import { ProductForm } from "@/components/ProductForm";
import { requireWorkspace } from "@/lib/workspace";
import { saveProduct } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const [categoriesRes, subcategoriesRes] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", workspace.id).order("sort_order"),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", workspace.id).order("sort_order"),
  ]);
  return (
    <>
      <div className="pagehead">
        <div><h1>New product</h1></div>
        <Link className="btn" href="/catalogue">Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow">
        <ProductForm action={saveProduct} categories={(categoriesRes.data ?? []) as { id: string; name: string }[]} subcategories={(subcategoriesRes.data ?? []) as { id: string; name: string; category_id: string }[]} submitLabel="Create product" workspaceId={workspace.id} />
      </div>
    </>
  );
}
