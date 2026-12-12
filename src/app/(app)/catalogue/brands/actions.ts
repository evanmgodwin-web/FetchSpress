"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { failTo, friendlyDbError, text } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

const HERE = "/catalogue/brands";
const done = (note: string): never => failTo(HERE, note, "ok");
const refresh = () => { revalidatePath(HERE); revalidatePath("/catalogue", "layout"); };
const dup = (e: { code?: string }) => e.code === "23505";

export async function addBrand(formData: FormData): Promise<void> {
  const name = text(formData, "name");
  if (!name) return failTo(HERE, "Enter a brand name.");
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("brands").insert({ workspace_id: workspace.id, name });
  if (error) return failTo(HERE, dup(error) ? `There is already a brand called “${name}”.` : friendlyDbError(error, "The brand"));
  refresh();
  return done(`Brand “${name}” added.`);
}

export async function renameBrand(formData: FormData): Promise<void> {
  const id = text(formData, "id"), name = text(formData, "name");
  if (!UUID_RE.test(id)) return failTo(HERE, "That brand could not be found.");
  if (!name) return failTo(HERE, "A brand needs a name.");
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("brands").update({ name }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(HERE, dup(error) ? `There is already a brand called “${name}”.` : friendlyDbError(error, "The brand"));
  refresh();
  return done("Brand renamed. Products that use it show the new name.");
}

export async function deleteBrand(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return failTo(HERE, "That brand could not be found.");
  const { supabase, workspace } = await requireWorkspace();
  const [{ count: products }, { count: systems }] = await Promise.all([
    supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("brand_id", id),
    supabase.from("systems").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("brand_id", id),
  ]);
  if ((products ?? 0) > 0) return failTo(HERE, `That brand is used by ${products} product${products === 1 ? "" : "s"}. Move or edit them first.`);
  if ((systems ?? 0) > 0) return failTo(HERE, "Delete or move this brand's systems first.");
  const { error } = await supabase.from("brands").delete().eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(HERE, error.code === "23503" ? "That brand is still in use." : friendlyDbError(error, "The brand"));
  refresh();
  return done("Brand deleted.");
}

export async function addSystem(formData: FormData): Promise<void> {
  const brandId = text(formData, "brand_id"), name = text(formData, "name");
  if (!UUID_RE.test(brandId)) return failTo(HERE, "That brand could not be found.");
  if (!name) return failTo(HERE, "Enter a system name.");
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("systems").insert({ workspace_id: workspace.id, brand_id: brandId, name });
  if (error) return failTo(HERE, dup(error) ? `This brand already has a system called “${name}”.` : friendlyDbError(error, "The system"));
  refresh();
  return done(`System “${name}” added.`);
}

export async function renameSystem(formData: FormData): Promise<void> {
  const id = text(formData, "id"), name = text(formData, "name");
  if (!UUID_RE.test(id)) return failTo(HERE, "That system could not be found.");
  if (!name) return failTo(HERE, "A system needs a name.");
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("systems").update({ name }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(HERE, dup(error) ? `This brand already has a system called “${name}”.` : friendlyDbError(error, "The system"));
  refresh();
  return done("System renamed. Products that use it show the new name.");
}

export async function deleteSystem(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return failTo(HERE, "That system could not be found.");
  const { supabase, workspace } = await requireWorkspace();
  const { count } = await supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("system_id", id);
  if ((count ?? 0) > 0) return failTo(HERE, `That system is used by ${count} product${count === 1 ? "" : "s"}. Move or edit them first.`);
  const { error } = await supabase.from("systems").delete().eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(HERE, error.code === "23503" ? "That system is still in use." : friendlyDbError(error, "The system"));
  refresh();
  return done("System deleted.");
}
