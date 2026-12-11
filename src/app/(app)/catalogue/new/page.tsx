import Link from "next/link";
import { ProductForm } from "@/components/ProductForm";
import { requireWorkspace } from "@/lib/workspace";
import { saveProduct } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const [brandsRes, systemsRes] = await Promise.all([
    supabase.from("brands").select("id, name").eq("workspace_id", workspace.id).order("name"),
    supabase.from("systems").select("id, name, brand_id").eq("workspace_id", workspace.id).order("name"),
  ]);
  return (
    <>
      <div className="pagehead">
        <div><h1>New product</h1></div>
        <Link className="btn" href="/catalogue">Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow">
        <ProductForm action={saveProduct} brands={(brandsRes.data ?? []) as { id: string; name: string }[]} systems={(systemsRes.data ?? []) as { id: string; name: string; brand_id: string }[]} submitLabel="Create product" />
      </div>
    </>
  );
}
