"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/format";
import { failTo, friendlyDbError, text, textOrNull, Check } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

export async function saveSupplier(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  const editing = id !== "";
  if (editing && !UUID_RE.test(id)) return redirect("/suppliers");
  const here = editing ? `/suppliers/${id}` : "/suppliers/new";
  const name = text(formData, "name");
  const c = new Check();
  if (!name) c.add("name", "Enter the supplier's company name.");
  const email = textOrNull(formData, "email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) c.add("email", "Enter a valid email address.");
  c.failIfAny(here);
  const row = {
    name, contact_name: textOrNull(formData, "contact_name"), email, phone: textOrNull(formData, "phone"),
    whatsapp: textOrNull(formData, "whatsapp"), address: textOrNull(formData, "address"), notes: textOrNull(formData, "notes"),
  };
  const { supabase, workspace } = await requireWorkspace();
  if (editing) {
    const { error } = await supabase.from("suppliers").update(row).eq("id", id);
    if (error) return failTo(here, friendlyDbError(error, "This supplier"));
    revalidatePath("/suppliers");
    return redirect(`/suppliers/${id}`);
  }
  const { data, error } = await supabase.from("suppliers").insert({ ...row, workspace_id: workspace.id }).select("id").single();
  if (error) return failTo(here, friendlyDbError(error, "This supplier"));
  revalidatePath("/suppliers");
  return redirect(`/suppliers/${(data as { id: string }).id}`);
}

/** Suppliers are archived, never deleted, so order history stays readable. */
export async function setSupplierArchived(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return redirect("/suppliers");
  const archive = text(formData, "archive") === "1";
  const supabase = await createClient();
  const { error } = await supabase.from("suppliers").update({ archived_at: archive ? new Date().toISOString() : null }).eq("id", id);
  if (error) return failTo(`/suppliers/${id}`, friendlyDbError(error, "This supplier"));
  revalidatePath("/suppliers");
  return redirect(`/suppliers/${id}`);
}
