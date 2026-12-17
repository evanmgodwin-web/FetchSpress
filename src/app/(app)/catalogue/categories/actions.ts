"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { failFields, failTo, friendlyDbError, text } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

const HERE = "/catalogue/categories";
const done = (note: string): never => failTo(HERE, note, "ok");
const refresh = () => { revalidatePath(HERE); revalidatePath("/catalogue", "layout"); };
const dup = (e: { code?: string }) => e.code === "23505";

export async function addCategory(formData: FormData): Promise<void> {
  const name = text(formData, "name");
  if (!name) return failFields(HERE, { name: "Enter a category name." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("categories").insert({ workspace_id: workspace.id, name });
  if (error) return dup(error) ? failFields(HERE, { name: `There is already a category called “${name}”.` }) : failTo(HERE, friendlyDbError(error, "The category"));
  refresh();
  return done(`Category “${name}” added.`);
}

export async function renameCategory(formData: FormData): Promise<void> {
  const id = text(formData, "id"), name = text(formData, "name");
  if (!UUID_RE.test(id)) return failTo(HERE, "That category could not be found.");
  if (!name) return failFields(HERE, { name: "A category needs a name." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("categories").update({ name }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return dup(error) ? failFields(HERE, { name: `There is already a category called “${name}”.` }) : failTo(HERE, friendlyDbError(error, "The category"));
  refresh();
  return done("Category renamed. Products that use it show the new name.");
}

export async function deleteCategory(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return failTo(HERE, "That category could not be found.");
  const { supabase, workspace } = await requireWorkspace();
  const [inCat, { count: subcategories }] = await Promise.all([
    supabase.from("product_categories").select("product_id").eq("workspace_id", workspace.id).eq("category_id", id).limit(5000),
    supabase.from("subcategories").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("category_id", id),
  ]);
  const products = new Set(((inCat.data ?? []) as { product_id: string }[]).map((r) => r.product_id)).size;
  if (products > 0) return failTo(HERE, `That category is used by ${products} product${products === 1 ? "" : "s"}. Move or edit them first.`);
  if ((subcategories ?? 0) > 0) return failTo(HERE, "Delete or move this category's subcategories first.");
  const { error } = await supabase.from("categories").delete().eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(HERE, error.code === "23503" ? "That category is still in use." : friendlyDbError(error, "The category"));
  refresh();
  return done("Category deleted.");
}

export async function addSubcategory(formData: FormData): Promise<void> {
  const categoryId = text(formData, "category_id"), name = text(formData, "name");
  if (!UUID_RE.test(categoryId)) return failTo(HERE, "That category could not be found.");
  if (!name) return failFields(HERE, { name: "Enter a subcategory name." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("subcategories").insert({ workspace_id: workspace.id, category_id: categoryId, name });
  if (error) return dup(error) ? failFields(HERE, { name: `This category already has a subcategory called “${name}”.` }) : failTo(HERE, friendlyDbError(error, "The subcategory"));
  refresh();
  return done(`Subcategory “${name}” added.`);
}

export async function renameSubcategory(formData: FormData): Promise<void> {
  const id = text(formData, "id"), name = text(formData, "name");
  if (!UUID_RE.test(id)) return failTo(HERE, "That subcategory could not be found.");
  if (!name) return failFields(HERE, { name: "A subcategory needs a name." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("subcategories").update({ name }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return dup(error) ? failFields(HERE, { name: `This category already has a subcategory called “${name}”.` }) : failTo(HERE, friendlyDbError(error, "The subcategory"));
  refresh();
  return done("Subcategory renamed. Products that use it show the new name.");
}

export async function deleteSubcategory(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return failTo(HERE, "That subcategory could not be found.");
  const { supabase, workspace } = await requireWorkspace();
  const { count } = await supabase.from("product_categories").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("subcategory_id", id);
  if ((count ?? 0) > 0) return failTo(HERE, `That subcategory is used by ${count} product${count === 1 ? "" : "s"}. Move or edit them first.`);
  const { error } = await supabase.from("subcategories").delete().eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(HERE, error.code === "23503" ? "That subcategory is still in use." : friendlyDbError(error, "The subcategory"));
  refresh();
  return done("Subcategory deleted.");
}

/** Saves the order of all categories (drag to reorder). Returns a message on failure, null on success. */
export async function reorderCategories(ids: string[]): Promise<string | null> {
  if (!Array.isArray(ids) || ids.some((x) => typeof x !== "string" || !UUID_RE.test(x))) return "That order could not be saved.";
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc("reorder_categories", { p_workspace: workspace.id, p_ids: ids });
  if (error) return error.code === "22023" ? error.message : friendlyDbError(error, "The order");
  refresh();
  return null;
}

/** Saves the order of one category's subcategories. */
export async function reorderSubcategories(categoryId: string, ids: string[]): Promise<string | null> {
  if (!UUID_RE.test(categoryId) || !Array.isArray(ids) || ids.some((x) => typeof x !== "string" || !UUID_RE.test(x))) return "That order could not be saved.";
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc("reorder_subcategories", { p_workspace: workspace.id, p_category: categoryId, p_ids: ids });
  if (error) return error.code === "22023" ? error.message : friendlyDbError(error, "The order");
  refresh();
  return null;
}
