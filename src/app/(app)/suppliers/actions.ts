"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { importance } from "@/lib/noteFlag";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/format";
import { failTo, friendlyDbError, text, textOrNull, Check } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

/** The two shipping-time fields (decision 297). An empty number means none is set. */
function readShipping(formData: FormData, c: Check): { default_ship_days: number | null; use_actual_shipping: boolean } {
  const raw = text(formData, "default_ship_days");
  if (raw && (!/^\d{1,3}$/.test(raw) || Number(raw) > 365)) c.add("default_ship_days", "Enter whole days from 0 to 365, or leave it empty.");
  return { default_ship_days: raw ? Number(raw) : null, use_actual_shipping: formData.get("use_actual_shipping") !== null };
}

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
  const daysRaw = text(formData, "default_production_days");
  if (daysRaw && (!/^\d{1,3}$/.test(daysRaw) || Number(daysRaw) < 1 || Number(daysRaw) > 365)) c.add("default_production_days", "Enter whole business days from 1 to 365, or leave it empty.");
  const shipping = readShipping(formData, c);
  c.failIfAny(here);
  const row = {
    ...shipping,
    name, contact_name: textOrNull(formData, "contact_name"), email, phone: textOrNull(formData, "phone"),
    whatsapp: textOrNull(formData, "whatsapp"), address: textOrNull(formData, "address"), notes: textOrNull(formData, "notes"),
    default_production_days: daysRaw ? Number(daysRaw) : null,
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

const DETAIL_FIELDS = ["contact_name", "email", "phone", "whatsapp", "address", "notes", "default_production_days"] as const;

/** Saves one line of the supplier's details, edited in place (decision 127). */
export async function setSupplierDetail(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  const field = text(formData, "field") as (typeof DETAIL_FIELDS)[number];
  if (!UUID_RE.test(id) || !DETAIL_FIELDS.includes(field)) return redirect("/suppliers");
  const here = `/suppliers/${id}`;
  const value = textOrNull(formData, field);
  const c = new Check();
  if (field === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) c.add(field, "Enter a valid email address.");
  if (field === "default_production_days" && value && (!/^\d{1,3}$/.test(value) || Number(value) < 1 || Number(value) > 365)) c.add(field, "Enter whole business days from 1 to 365, or leave it empty.");
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("suppliers").update({ [field]: field === "default_production_days" && value ? Number(value) : value, ...(field === "notes" ? importance(formData, value) : {}) }).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "This supplier"));
  revalidatePath("/suppliers");
  revalidatePath(here);
  return redirect(here);
}

/** Saves a supplier's shipping time from its profile (decision 297). Estimates are worked out when shown, so every open order follows. */
export async function setSupplierShipping(formData: FormData): Promise<void> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return redirect("/suppliers");
  const here = `/suppliers/${id}`;
  const c = new Check();
  const shipping = readShipping(formData, c);
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("suppliers").update(shipping).eq("workspace_id", workspace.id).eq("id", id);
  if (error) return failTo(here, friendlyDbError(error, "This supplier"));
  revalidatePath("/", "layout");
  return redirect(here);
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
