"use server";

import { revalidatePath } from "next/cache";
import { friendlyDbError } from "@/lib/forms";
import { allProducts } from "@/lib/pagedProducts";
import { gtinValid } from "@/lib/shopifyImport";
import { requireWorkspace } from "@/lib/workspace";

export type ImportRow = { sku: string; name: string; gtin: string; msrp: number | null; category: string; subcategory: string };
export type ImportResult = {
  ok: boolean; message?: string;
  created: number; updated: number; same: number; skipped: number; categories: number; subcategories: number;
  failed: { sku: string; message: string }[];
};

const MAX_BATCH = 200;
const lc = (s: string) => s.toLowerCase();
const empty = (message?: string): ImportResult => ({ ok: !message, message, created: 0, updated: 0, same: 0, skipped: 0, categories: 0, subcategories: 0, failed: [] });

type Product = { id: string; sku: string; name: string; gtin: string | null; msrp: number | null; category_id: string | null; subcategory_id: string | null };

/**
 * Writes one batch of reviewed rows. The browser sends batches of up to 200; everything is checked again here
 * and matched by SKU on the server, so running an import twice never creates duplicates (decision 34, 78).
 * Writes go through the signed-in person's own permissions (row-level security), like every other page.
 */
export async function importBatch(input: { rows: ImportRow[]; create: boolean; update: boolean }): Promise<ImportResult> {
  if (!input || !Array.isArray(input.rows)) return empty("Nothing to import.");
  if (input.rows.length > MAX_BATCH) return empty("That batch is too large.");
  const { supabase, workspace } = await requireWorkspace();
  const out = empty();
  const ws = workspace.id;

  const [catRes, subRes, products] = await Promise.all([
    supabase.from("categories").select("id, name").eq("workspace_id", ws),
    supabase.from("subcategories").select("id, name, category_id").eq("workspace_id", ws),
    allProducts<Product>(supabase, ws, "id, sku, name, gtin, msrp, category_id, subcategory_id"),
  ]);
  if (catRes.error || subRes.error || products === null) return empty("The catalogue could not be read. Please try again.");
  const cats = new Map((catRes.data as { id: string; name: string }[]).map((c) => [lc(c.name), c.id]));
  const subs = new Map((subRes.data as { id: string; name: string; category_id: string }[]).map((s) => [`${s.category_id}|${lc(s.name)}`, s.id]));
  const subCat = new Map((subRes.data as { id: string; category_id: string }[]).map((s) => [s.id, s.category_id]));
  const bySku = new Map(products.map((p) => [lc(p.sku), p]));

  async function categoryId(name: string): Promise<string | null> {
    if (!name) return null;
    const found = cats.get(lc(name));
    if (found) return found;
    if (!input.create) return null;
    const { data, error } = await supabase.from("categories").insert({ workspace_id: ws, name }).select("id").single();
    if (error) {
      const again = await supabase.from("categories").select("id").eq("workspace_id", ws).ilike("name", name.replace(/[%_\\]/g, "\\$&")).maybeSingle();
      const id = (again.data as { id: string } | null)?.id ?? null;
      if (id) cats.set(lc(name), id);
      return id;
    }
    out.categories++;
    cats.set(lc(name), (data as { id: string }).id);
    return (data as { id: string }).id;
  }
  async function subcategoryId(name: string, catId: string | null): Promise<string | null> {
    if (!name || !catId) return null;
    const k = `${catId}|${lc(name)}`;
    const found = subs.get(k);
    if (found) return found;
    if (!input.create) return null;
    const { data, error } = await supabase.from("subcategories").insert({ workspace_id: ws, category_id: catId, name }).select("id").single();
    if (error) {
      const again = await supabase.from("subcategories").select("id").eq("workspace_id", ws).eq("category_id", catId).ilike("name", name.replace(/[%_\\]/g, "\\$&")).maybeSingle();
      const id = (again.data as { id: string } | null)?.id ?? null;
      if (id) subs.set(k, id);
      return id;
    }
    out.subcategories++;
    subs.set(k, (data as { id: string }).id);
    subCat.set((data as { id: string }).id, catId);
    return (data as { id: string }).id;
  }

  type NewRow = { workspace_id: string; name: string; sku: string; gtin: string | null; msrp: number | null; category_id: string | null; subcategory_id: string | null };
  const inserts: NewRow[] = [];
  const seen = new Set<string>();

  for (const raw of input.rows) {
    const sku = String(raw.sku ?? "").trim().slice(0, 200);
    const name = String(raw.name ?? "").trim().slice(0, 300);
    if (!sku || !name || seen.has(lc(sku))) { out.skipped++; continue; }
    seen.add(lc(sku));
    const gtin = raw.gtin && gtinValid(String(raw.gtin)) ? String(raw.gtin) : "";
    const msrp = typeof raw.msrp === "number" && Number.isFinite(raw.msrp) && raw.msrp >= 0 && raw.msrp < 1e10 ? Math.round(raw.msrp * 100) / 100 : null;
    const catName = String(raw.category ?? "").trim().slice(0, 200);
    const subName = String(raw.subcategory ?? "").trim().slice(0, 200);
    const ex = bySku.get(lc(sku));

    if (ex) {
      if (!input.update) { out.skipped++; continue; }
      const patch: Record<string, string | number | null> = {};
      if (name !== ex.name) patch.name = name;
      if (gtin && gtin !== (ex.gtin ?? "")) patch.gtin = gtin;
      if (msrp !== null && msrp !== ex.msrp) patch.msrp = msrp;
      if (catName) {
        const cid = await categoryId(catName);
        if (cid) {
          const sid = await subcategoryId(subName, cid);
          if (cid !== ex.category_id) {
            patch.category_id = cid;
            // keep the subcategory in step with the category (a subcategory must belong to its category)
            patch.subcategory_id = sid ?? (ex.subcategory_id && subCat.get(ex.subcategory_id) === cid ? ex.subcategory_id : null);
          } else if (sid && sid !== ex.subcategory_id) patch.subcategory_id = sid;
        }
      }
      if (Object.keys(patch).length === 0) { out.same++; continue; }
      const { error } = await supabase.from("products").update(patch).eq("workspace_id", ws).eq("id", ex.id);
      if (error) out.failed.push({ sku, message: friendlyDbError(error, "This product") });
      else out.updated++;
      continue;
    }

    const cid = await categoryId(catName);
    const sid = await subcategoryId(subName, cid);
    inserts.push({ workspace_id: ws, name, sku, gtin: gtin || null, msrp, category_id: cid, subcategory_id: cid ? sid : null });
  }

  if (inserts.length > 0) {
    const bulk = await supabase.from("products").insert(inserts);
    if (!bulk.error) out.created += inserts.length;
    else {
      // One bad row must not sink the batch: write the rows one at a time to find it.
      for (const r of inserts) {
        const one = await supabase.from("products").insert(r);
        if (one.error) out.failed.push({ sku: r.sku, message: one.error.code === "23505" ? "That SKU already exists." : friendlyDbError(one.error, "This product") });
        else out.created++;
      }
    }
  }
  revalidatePath("/catalogue", "layout");
  return out;
}
