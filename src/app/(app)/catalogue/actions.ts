"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/format";
import { Check, failFields, failTo, friendlyDbError, parseMoney, parsePositive, text, textOrNull, type FieldErrors } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";

import { parseKeys, toRpc } from "@/lib/memberships";

/** Returns an error to show as a toast (the form keeps what was typed), or redirects to the product on success (decision 85). */
export async function saveProduct(formData: FormData): Promise<{ error: string; fields?: FieldErrors } | { id: string } | void> {
  const id = text(formData, "id");
  const editing = id !== "";
  if (editing && !UUID_RE.test(id)) return redirect("/catalogue");

  // Every check runs, so all the problems show at once on their fields (decision 107).
  const c = new Check();
  const name = text(formData, "name");
  const sku = text(formData, "sku");
  if (!name) c.add("name", "Enter a product name.");
  if (!sku) c.add("sku", "Enter a SKU.");
  const cats = parseKeys(formData.getAll("membership"));
  c.addIf("membership_pick", cats.error);
  const msrp = parseMoney(text(formData, "msrp"), 2, "MSRP");
  c.addIf("msrp", msrp.error);
  const gtin = textOrNull(formData, "gtin");
  if (gtin && !/^\d{8}$|^\d{12,14}$/.test(gtin)) c.add("gtin", "A GTIN has 8, 12, 13 or 14 digits.");
  const l = parsePositive(text(formData, "length_value"), "Length");
  const w = parsePositive(text(formData, "width_value"), "Width");
  const h = parsePositive(text(formData, "height_value"), "Height");
  c.addIf("length_value", l.error).addIf("width_value", w.error).addIf("height_value", h.error);
  const filled = [l.value, w.value, h.value].filter((n) => n !== null).length;
  if (!l.error && !w.error && !h.error && filled !== 0 && filled !== 3) {
    const msg = "Enter all three sizes (length, width, height) or leave all three blank.";
    if (l.value === null) c.add("length_value", msg);
    if (w.value === null) c.add("width_value", msg);
    if (h.value === null) c.add("height_value", msg);
  }
  const unit = text(formData, "dimension_unit");
  if (!["mm", "cm", "in"].includes(unit)) c.add("dimension_unit", "Choose a unit for the size.");
  if (!c.ok) return { error: Object.values(c.fields)[0], fields: c.fields };

  const row = {
    name, sku, gtin, msrp: msrp.value, notes: textOrNull(formData, "notes"),
    length_value: l.value, width_value: w.value, height_value: h.value, dimension_unit: unit,
  };
  const { supabase, workspace } = await requireWorkspace();
  if (editing) {
    const { error } = await supabase.from("products").update(row).eq("id", id);
    if (error) return error.code === "23505" ? { error: "Another product already uses that SKU.", fields: { sku: "Another product already uses that SKU." } } : { error: friendlyDbError(error, "This product") };
    const setCats = await supabase.rpc("set_product_categories", { p_workspace: workspace.id, p_product: id, p_items: toRpc(cats.items) });
    if (setCats.error) return { error: `The product was saved, but its categories were not. ${friendlyDbError(setCats.error, "The categories")}` };
    revalidatePath("/catalogue");
    // The product form asks to stay put and opens the product itself, so it can step off the unsaved-changes guard first (decision 118).
    if (formData.get("no_redirect") === "1") return { id };
    return redirect(`/catalogue/${id}`);
  }
  const { data, error } = await supabase.from("products").insert({ ...row, workspace_id: workspace.id }).select("id").single();
  if (error) return error.code === "23505" ? { error: "Another product already uses that SKU.", fields: { sku: "Another product already uses that SKU." } } : { error: friendlyDbError(error, "This product") };
  const newId = (data as { id: string }).id;
  if (cats.items.length > 0) {
    const setCats = await supabase.rpc("set_product_categories", { p_workspace: workspace.id, p_product: newId, p_items: toRpc(cats.items) });
    if (setCats.error) return { error: `The product was created, but its categories were not. ${friendlyDbError(setCats.error, "The categories")} Open it to add them.` };
  }
  // Duplicating a product with its suppliers (decision 168): the same supplier prices, read from the source product here on the server.
  const copyFrom = text(formData, "copy_from");
  if (copyFrom && formData.get("copy_suppliers") === "1" && UUID_RE.test(copyFrom)) {
    const src = await supabase.from("supplier_products").select("supplier_id, current_unit_cost, use_for_margin").eq("workspace_id", workspace.id).eq("product_id", copyFrom).is("archived_at", null).order("created_at").order("id");
    const rows = (src.error ? [] : (src.data ?? [])) as { supplier_id: string; current_unit_cost: number | string; use_for_margin: boolean }[];
    for (const r of rows) {
      const ins = await supabase.from("supplier_products").insert({ workspace_id: workspace.id, product_id: newId, supplier_id: r.supplier_id, current_unit_cost: r.current_unit_cost });
      if (ins.error) return redirect(`/catalogue/${newId}?error=${encodeURIComponent(`The product was created, but its suppliers were not all copied. ${friendlyDbError(ins.error, "A supplier price")} Add the rest here.`)}`);
    }
    const margin = rows.find((r) => r.use_for_margin);
    if (margin) await supabase.from("supplier_products").update({ use_for_margin: true }).eq("workspace_id", workspace.id).eq("product_id", newId).eq("supplier_id", margin.supplier_id);
  }
  revalidatePath("/catalogue");
  // The product form asks to stay on the page, then opens the product itself (it may have a picture to attach first).
  if (formData.get("no_redirect") === "1") return { id: newId };
  return redirect(`/catalogue/${newId}`);
}

export async function addSupplierPrice(formData: FormData): Promise<void> {
  const productId = text(formData, "product_id");
  if (!UUID_RE.test(productId)) return redirect("/catalogue");
  const here = `/catalogue/${productId}`;
  const newName = text(formData, "new_supplier");
  const supplierId = text(formData, "supplier_id");
  const c = new Check();
  if (!newName && !UUID_RE.test(supplierId)) c.add("supplier_id", "Choose a supplier or enter a new one below.").add("new_supplier", "Enter the new supplier's name, or choose one above.");
  const cost = parseMoney(text(formData, "unit_cost"), 4, "Unit cost");
  c.addIf("unit_cost", cost.error);
  if (!cost.error && cost.value === null) c.add("unit_cost", "Enter the unit cost.");
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  let sid = supplierId;
  if (newName) {
    const made = await supabase.from("suppliers").insert({ workspace_id: workspace.id, name: newName }).select("id").single();
    if (made.error) return made.error.code === "23505" ? failFields(here, { new_supplier: "A supplier with that name already exists. Choose it from the list instead." }) : failTo(here, friendlyDbError(made.error, "This supplier"));
    sid = (made.data as { id: string }).id;
  }
  const { data, error } = await supabase.from("supplier_products").insert({ workspace_id: workspace.id, product_id: productId, supplier_id: sid, current_unit_cost: cost.value }).select("id").single();
  if (error) return error.code === "23505" ? failFields(here, { supplier_id: "That supplier already has a price for this product.", new_supplier: "That supplier already has a price for this product." }) : failTo(here, friendlyDbError(error, "This price"));
  if (formData.get("use_for_margin") === "on") {
    // The insert may already have flagged it (first price); an update then changes nothing.
    const flag = await supabase.from("supplier_products").update({ use_for_margin: true }).eq("id", (data as { id: string }).id);
    if (flag.error) return failTo(here, friendlyDbError(flag.error, "This price"));
  }
  revalidatePath(here);
  return redirect(here);
}

/** Where a price action returns to: the product, or the supplier's price book it was used from. Nothing else is accepted. */
function priceReturn(formData: FormData, productId: string): string {
  const supplier = text(formData, "from_supplier");
  return UUID_RE.test(supplier) ? `/suppliers/${supplier}` : `/catalogue/${productId}`;
}

/** Adds products to a supplier's price book, from the supplier's side, each with its cost. A price archived earlier comes back with the new cost. */
export async function addPriceBookEntry(formData: FormData): Promise<void> {
  const supplierId = text(formData, "from_supplier");
  if (!UUID_RE.test(supplierId)) return redirect("/suppliers");
  const here = `/suppliers/${supplierId}`;
  const ids = [...new Set(formData.getAll("product_id").map(String))].filter((id) => UUID_RE.test(id)).slice(0, 100);
  const c = new Check();
  if (ids.length === 0) c.add("product_search", "Choose at least one product.");
  const costs = new Map<string, number>();
  for (const id of ids) {
    const cost = parseMoney(text(formData, `cost_${id}`), 4, "Unit cost");
    c.addIf(`cost_${id}`, cost.error);
    if (!cost.error && cost.value === null) c.add(`cost_${id}`, "Enter the unit cost.");
    if (cost.value !== null && cost.value !== undefined) costs.set(id, cost.value);
  }
  c.failIfAny(here);
  const { supabase, workspace } = await requireWorkspace();
  const old = await supabase.from("supplier_products").select("id, product_id, archived_at").eq("workspace_id", workspace.id).eq("supplier_id", supplierId).in("product_id", ids);
  const had = new Map(((old.data ?? []) as { id: string; product_id: string; archived_at: string | null }[]).map((r) => [r.product_id, r]));
  for (const id of ids) {
    const was = had.get(id);
    if (was && !was.archived_at) continue; // already in the book, for example added in another tab
    const { error } = was
      ? await supabase.from("supplier_products").update({ archived_at: null, current_unit_cost: costs.get(id) }).eq("id", was.id)
      : await supabase.from("supplier_products").insert({ workspace_id: workspace.id, product_id: id, supplier_id: supplierId, current_unit_cost: costs.get(id) });
    if (error) return failTo(here, friendlyDbError(error, "This price"));
    revalidatePath(`/catalogue/${id}`);
  }
  revalidatePath(here);
  return redirect(here);
}

/** Saves a supplier price's current cost and, when ticked, makes it the one margin uses. */
export async function saveSupplierPrice(formData: FormData): Promise<void> {
  const productId = text(formData, "product_id");
  const priceId = text(formData, "price_id");
  if (!UUID_RE.test(productId) || !UUID_RE.test(priceId)) return redirect("/catalogue");
  const here = priceReturn(formData, productId);
  const cost = parseMoney(text(formData, "unit_cost"), 4, "Unit cost");
  const c = new Check();
  c.addIf("unit_cost", cost.error);
  if (!cost.error && cost.value === null) c.add("unit_cost", "Enter the unit cost.");
  c.failIfAny(here);
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("supplier_products").update({ current_unit_cost: cost.value }).eq("id", priceId);
  if (error) return failTo(here, friendlyDbError(error, "This price"));
  revalidatePath(here);
  return redirect(here);
}

/** Makes this supplier price the one margin uses (the Use for margin tick on a card). Saves at once; the margin then recalculates. */
export async function setSupplierMargin(formData: FormData): Promise<void> {
  const productId = text(formData, "product_id");
  const priceId = text(formData, "price_id");
  if (!UUID_RE.test(productId) || !UUID_RE.test(priceId)) return redirect("/catalogue");
  const here = `/catalogue/${productId}`;
  const { supabase } = await requireWorkspace();
  // A price can already be flagged in the database without being the one shown as ticked: the person's earlier tick is older than
  // the product's latest order, so the order's supplier is the one in use. Ticking it again must count as a new choice, so clear the
  // flag first; setting it afterwards records the time of this tick and clears the flag on the other prices.
  const clear = await supabase.from("supplier_products").update({ use_for_margin: false }).eq("id", priceId).eq("product_id", productId).eq("use_for_margin", true);
  if (clear.error) return failTo(here, friendlyDbError(clear.error, "This price"));
  const flag = await supabase.from("supplier_products").update({ use_for_margin: true }).eq("id", priceId).eq("product_id", productId).select("id");
  if (flag.error) return failTo(here, friendlyDbError(flag.error, "This price"));
  if (!flag.data || flag.data.length === 0) return failTo(here, "That price could not be found. Refresh the page and try again.");
  revalidatePath(here);
  return redirect(here);
}

export async function reactivateSupplierPrice(formData: FormData): Promise<void> {
  const productId = text(formData, "product_id");
  const priceId = text(formData, "price_id");
  if (!UUID_RE.test(productId) || !UUID_RE.test(priceId)) return redirect("/catalogue");
  const here = `/catalogue/${productId}`;
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("supplier_products").update({ archived_at: null }).eq("id", priceId);
  if (error) return failTo(here, friendlyDbError(error, "This price"));
  revalidatePath(here);
  return redirect(here);
}

export async function archiveSupplierPrice(formData: FormData): Promise<void> {
  const productId = text(formData, "product_id");
  const priceId = text(formData, "price_id");
  if (!UUID_RE.test(productId) || !UUID_RE.test(priceId)) return redirect("/catalogue");
  const here = priceReturn(formData, productId);
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("supplier_products").update({ archived_at: new Date().toISOString() }).eq("id", priceId);
  if (error) return failTo(here, friendlyDbError(error, "This price"));
  revalidatePath(here);
  return redirect(here);
}
