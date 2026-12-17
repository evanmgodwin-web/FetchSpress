"use server";

import { revalidatePath } from "next/cache";
import { friendlyDbError } from "@/lib/forms";
import { IMAGE_TYPES, storagePath } from "@/lib/files";
import { UUID_RE } from "@/lib/format";
import type { CreatedItem, ImageItem, PrevValues, UpdatedItem } from "@/lib/importUndo";
import { allProducts, allRows } from "@/lib/pagedProducts";
import { toRpc, type Membership } from "@/lib/memberships";
import { gtinValid, shopifyImageUrl, type FeedProduct } from "@/lib/shopifyImport";
import { fetchShopifyFeed } from "@/lib/shopifyProducts";
import { accessTokenFor } from "@/lib/shopifyToken";
import { requireWorkspace } from "@/lib/workspace";

export type ImportRow = { shopifyProductId?: string; shopifyVariantId?: string; sku: string; name: string; gtin: string; msrp: number | null; category: string; subcategory: string };
export type ImportResult = {
  ok: boolean; message?: string;
  created: number; updated: number; same: number; skipped: number; categories: number; subcategories: number;
  failed: { sku: string; message: string }[];
  // what the batch changed, so the browser can offer "Undo import"
  createdItems: CreatedItem[]; updatedItems: UpdatedItem[]; newCategoryIds: string[]; newSubcategoryIds: string[];
};

const MAX_BATCH = 200;
const lc = (s: string) => s.toLowerCase();
const empty = (message?: string): ImportResult => ({ ok: !message, message, created: 0, updated: 0, same: 0, skipped: 0, categories: 0, subcategories: 0, failed: [], createdItems: [], updatedItems: [], newCategoryIds: [], newSubcategoryIds: [] });

type Product = { id: string; shopify_variant_id: string | null; sku: string; name: string; gtin: string | null; msrp: number | string | null; category_id: string | null; subcategory_id: string | null };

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
    allProducts<Product>(supabase, ws, "id, shopify_variant_id, sku, name, gtin, msrp, category_id, subcategory_id"),
  ]);
  if (catRes.error || subRes.error || products === null) return empty("The catalogue could not be read. Please try again.");
  const cats = new Map((catRes.data as { id: string; name: string }[]).map((c) => [lc(c.name), c.id]));
  const subs = new Map((subRes.data as { id: string; name: string; category_id: string }[]).map((s) => [`${s.category_id}|${lc(s.name)}`, s.id]));
  // Every product's categories now (decision 156). An import only adds to them, and undo puts the earlier list back.
  const pcRows = await allRows<{ product_id: string; category_id: string; subcategory_id: string | null }>(supabase, "product_categories", ws, "product_id, category_id, subcategory_id");
  if (pcRows === null) return empty("The catalogue could not be read. Please try again.");
  const memberOf = new Map<string, Membership[]>();
  for (const r of pcRows) memberOf.set(r.product_id, [...(memberOf.get(r.product_id) ?? []), { categoryId: r.category_id, subcategoryId: r.subcategory_id }]);
  const bySku = new Map(products.map((p) => [lc(p.sku), { ...p, msrp: p.msrp === null ? null : Number(p.msrp) }]));
  const byVariant = new Map(products.filter((p) => p.shopify_variant_id).map((p) => [p.shopify_variant_id as string, bySku.get(lc(p.sku))!]));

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
    out.newCategoryIds.push((data as { id: string }).id);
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
    out.newSubcategoryIds.push((data as { id: string }).id);
    subs.set(k, (data as { id: string }).id);
    return (data as { id: string }).id;
  }

  type NewRow = { shopify_product_id: string | null; shopify_variant_id: string | null; workspace_id: string; name: string; sku: string; gtin: string | null; msrp: number | null; category_id: string | null; subcategory_id: string | null };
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
    const vId = typeof raw.shopifyVariantId === "string" && raw.shopifyVariantId.trim() ? raw.shopifyVariantId.trim().slice(0, 200) : null;
    const pId = typeof raw.shopifyProductId === "string" && raw.shopifyProductId.trim() ? raw.shopifyProductId.trim().slice(0, 200) : null;
    const linked = vId ? byVariant.get(vId) : undefined;
    const ex = linked ?? bySku.get(lc(sku));

    if (ex) {
      if (!input.update) { out.skipped++; continue; }
      const patch: Record<string, string | number | null> = {};
      // A SKU changed in Shopify follows the link, unless another product already uses the new SKU.
      if (linked && lc(sku) !== lc(ex.sku) && !bySku.has(lc(sku))) patch.sku = sku;
      if (vId && !ex.shopify_variant_id && !byVariant.has(vId)) { patch.shopify_variant_id = vId; patch.shopify_product_id = pId; }
      if (name !== ex.name) patch.name = name;
      if (gtin && gtin !== (ex.gtin ?? "")) patch.gtin = gtin;
      if (msrp !== null && msrp !== ex.msrp) patch.msrp = msrp;
      // The category is added next to the ones the product already has (never replacing them); a bare category is not added
      // when the product is already in one of its subcategories.
      const before = memberOf.get(ex.id) ?? [];
      let after = before;
      if (catName) {
        const cid = await categoryId(catName);
        if (cid) {
          const sid = await subcategoryId(subName, cid);
          const want: Membership = { categoryId: cid, subcategoryId: sid };
          const have = before.some((m) => m.categoryId === cid && (sid ? m.subcategoryId === sid : true));
          if (!have) after = [...before.filter((m) => !(sid && m.categoryId === cid && m.subcategoryId === null)), want];
        }
      }
      const catChanged = after !== before;
      if (Object.keys(patch).length === 0 && !catChanged) { out.same++; continue; }
      const prev: PrevValues = { name: ex.name, gtin: ex.gtin, msrp: ex.msrp, category_id: ex.category_id, subcategory_id: ex.subcategory_id, memberships: before.map((m) => ({ c: m.categoryId, s: m.subcategoryId })) };
      // The categories are written first: setting them can touch the product row, and the version number kept for undo must be the last one.
      if (catChanged) {
        const setCats = await supabase.rpc("set_product_categories", { p_workspace: ws, p_product: ex.id, p_items: toRpc(after) });
        if (setCats.error) { out.failed.push({ sku, message: friendlyDbError(setCats.error, "The categories") }); continue; }
      }
      const upd = Object.keys(patch).length > 0
        ? await supabase.from("products").update(patch).eq("workspace_id", ws).eq("id", ex.id).select("row_version").single()
        : await supabase.from("products").select("row_version").eq("workspace_id", ws).eq("id", ex.id).single();
      if (upd.error) out.failed.push({ sku, message: friendlyDbError(upd.error, "This product") });
      else {
        out.updated++; out.updatedItems.push({ id: ex.id, sku, prev, rowVersion: Number((upd.data as { row_version: number }).row_version) });
        memberOf.set(ex.id, after);
      }
      continue;
    }

    const cid = await categoryId(catName);
    const sid = await subcategoryId(subName, cid);
    inserts.push({ shopify_product_id: vId ? pId : null, shopify_variant_id: vId, workspace_id: ws, name, sku, gtin: gtin || null, msrp, category_id: cid, subcategory_id: cid ? sid : null });
  }

  if (inserts.length > 0) {
    const bulk = await supabase.from("products").insert(inserts).select("id, sku");
    if (!bulk.error) { out.created += inserts.length; out.createdItems.push(...(bulk.data as CreatedItem[])); }
    else {
      // One bad row must not sink the batch: write the rows one at a time to find it.
      for (const r of inserts) {
        const one = await supabase.from("products").insert(r).select("id, sku").single();
        if (one.error) out.failed.push({ sku: r.sku, message: one.error.code === "23505" ? "That SKU already exists." : friendlyDbError(one.error, "This product") });
        else { out.created++; out.createdItems.push(one.data as CreatedItem); }
      }
    }
  }
  revalidatePath("/catalogue", "layout");
  return out;
}

// ---------------------------------------------------------------- images

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_BATCH = 6;
export type ImageResult = { added: ImageItem[]; skipped: number; failed: { sku: string; message: string }[] };

/**
 * Downloads each product's picture from Shopify's image host and stores it as the product's main image.
 * Safety: only https://cdn.shopify.com addresses are fetched, redirects are not followed, the type must be an
 * image, and the size is capped. A product that already has an image keeps it (an import never replaces one).
 */
export async function importImages(input: { items: { productId: string; sku: string; url: string }[] }): Promise<ImageResult> {
  const out: ImageResult = { added: [], skipped: 0, failed: [] };
  if (!input || !Array.isArray(input.items) || input.items.length > IMAGE_BATCH) return { ...out, failed: [{ sku: "", message: "That batch of images is too large." }] };
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const wanted = input.items.map((i) => String(i.productId ?? "")).filter((i) => UUID_RE.test(i));
  if (wanted.length === 0) return out;
  const found = await supabase.from("products").select("id, sku, primary_image_file_id").eq("workspace_id", ws).in("id", wanted);
  if (found.error) return { ...out, failed: [{ sku: "", message: "The products could not be read." }] };
  const byId = new Map((found.data as { id: string; sku: string; primary_image_file_id: string | null }[]).map((p) => [p.id, p]));

  await Promise.all(input.items.map(async (item) => {
    const product = byId.get(String(item.productId ?? ""));
    const sku = product?.sku ?? String(item.sku ?? "");
    const url = shopifyImageUrl(String(item.url ?? ""));
    if (!product || !url || product.primary_image_file_id) { out.skipped++; return; }
    try {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000), headers: { accept: "image/*" } });
      if (!res.ok) { out.failed.push({ sku, message: "Shopify did not return the image." }); return; }
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!(IMAGE_TYPES as readonly string[]).includes(type)) { out.failed.push({ sku, message: "That link is not a picture we can store." }); return; }
      const declared = Number(res.headers.get("content-length") ?? "0");
      if (declared > MAX_IMAGE_BYTES) { out.failed.push({ sku, message: "The image is larger than 10 MB." }); return; }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) { out.failed.push({ sku, message: "The image is empty or larger than 10 MB." }); return; }
      const fileId = crypto.randomUUID();
      const base = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "") || "image";
      const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/heic" ? "heic" : "jpg";
      const name = /\.(jpe?g|png|webp|heic)$/i.test(base) ? base : `${base}.${ext}`;
      const path = storagePath(ws, fileId, name);
      const up = await supabase.storage.from("workspace-files").upload(path, bytes, { contentType: type, upsert: false });
      if (up.error) { out.failed.push({ sku, message: "The image could not be stored." }); return; }
      const ins = await supabase.from("files").insert({
        id: fileId, workspace_id: ws, purpose: "product_image", storage_path: path,
        original_name: name.slice(-120), content_type: type, size_bytes: bytes.length, product_id: product.id,
      });
      if (ins.error) { out.failed.push({ sku, message: friendlyDbError(ins.error, "This image") }); return; }
      const upd = await supabase.from("products").update({ primary_image_file_id: fileId }).eq("workspace_id", ws).eq("id", product.id).is("primary_image_file_id", null).select("row_version").single();
      if (upd.error) { out.failed.push({ sku, message: friendlyDbError(upd.error, "This product") }); return; }
      out.added.push({ productId: product.id, fileId, rowVersion: Number((upd.data as { row_version: number }).row_version) });
    } catch {
      out.failed.push({ sku, message: "The image could not be downloaded." });
    }
  }));
  revalidatePath("/catalogue", "layout");
  return out;
}

// ---------------------------------------------------------------- undo

export type UndoChunk = { created: string[]; updated: UpdatedItem[]; images: ImageItem[]; categories: string[]; subcategories: string[] };
export type UndoResult = { ok: boolean; message?: string; removed: number; restored: number; keptInUse: number; changedSince: number; failed: number };

const MAX_UNDO_ITEMS = 200;

/**
 * Reverses part of an import: deletes products the import created, restores the earlier values of products it
 * updated, removes images it added, and deletes categories it created that nothing uses. Anything a person edited
 * after the import (the product's version number moved on) is left alone and counted, never overwritten.
 */
export async function undoImportChunk(chunk: UndoChunk): Promise<UndoResult> {
  const res: UndoResult = { ok: true, removed: 0, restored: 0, keptInUse: 0, changedSince: 0, failed: 0 };
  const bad = (message: string): UndoResult => ({ ...res, ok: false, message });
  if (!chunk || ![chunk.created, chunk.updated, chunk.images, chunk.categories, chunk.subcategories].every(Array.isArray)) return bad("Nothing to undo.");
  if (chunk.created.length + chunk.updated.length + chunk.images.length + chunk.categories.length + chunk.subcategories.length > MAX_UNDO_ITEMS * 3) return bad("That request is too large.");
  const ids = [...chunk.created, ...chunk.updated.map((u) => u.id), ...chunk.images.map((i) => i.productId), ...chunk.images.map((i) => i.fileId), ...chunk.categories, ...chunk.subcategories];
  if (!ids.every((i) => typeof i === "string" && UUID_RE.test(i))) return bad("Nothing to undo.");
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  // 1. products the import created
  if (chunk.created.length > 0) {
    const del = await supabase.rpc("undo_import_products", { p_workspace: ws, p_ids: chunk.created });
    if (del.error) return bad("The products could not be removed. Nothing else was changed in this step.");
    const kept = (del.data as string[] | null) ?? [];
    res.keptInUse += kept.length;
    res.removed += chunk.created.length - kept.length;
  }

  // 2. products the import updated (and images it added to them)
  const imageByProduct = new Map(chunk.images.map((i) => [i.productId, i]));
  const handled = new Set<string>();
  for (const u of chunk.updated) {
    handled.add(u.id);
    const img = imageByProduct.get(u.id);
    const expected = img ? img.rowVersion : u.rowVersion;
    const patch: Record<string, string | number | null> = { name: u.prev.name, gtin: u.prev.gtin, msrp: u.prev.msrp };
    // An import made after decision 156 remembers the whole list of categories; an older record only knows the main one.
    if (!Array.isArray(u.prev.memberships)) { patch.category_id = u.prev.category_id; patch.subcategory_id = u.prev.subcategory_id; }
    if (img) patch.primary_image_file_id = null;
    const { data, error } = await supabase.from("products").update(patch).eq("workspace_id", ws).eq("id", u.id).eq("row_version", expected).select("id");
    if (error) res.failed++;
    else if (!data || data.length === 0) res.changedSince++;
    else {
      res.restored++;
      if (Array.isArray(u.prev.memberships)) {
        const back = await supabase.rpc("set_product_categories", { p_workspace: ws, p_product: u.id, p_items: u.prev.memberships });
        if (back.error) res.failed++;
      }
      if (img) await supabase.from("files").update({ removed_at: new Date().toISOString() }).eq("workspace_id", ws).eq("id", img.fileId);
    }
  }
  // images added to products that the import did not otherwise change (and that were not created by it)
  const createdSet = new Set(chunk.created);
  for (const img of chunk.images) {
    if (handled.has(img.productId) || createdSet.has(img.productId)) continue;
    const { data, error } = await supabase.from("products").update({ primary_image_file_id: null }).eq("workspace_id", ws).eq("id", img.productId).eq("row_version", img.rowVersion).select("id");
    if (error) res.failed++;
    else if (!data || data.length === 0) res.changedSince++;
    else {
      res.restored++;
      await supabase.from("files").update({ removed_at: new Date().toISOString() }).eq("workspace_id", ws).eq("id", img.fileId);
    }
  }

  // 3. categories the import created that nothing uses any more (a delete that is blocked simply stays)
  for (const id of chunk.subcategories) await supabase.from("subcategories").delete().eq("workspace_id", ws).eq("id", id);
  for (const id of chunk.categories) await supabase.from("categories").delete().eq("workspace_id", ws).eq("id", id);

  revalidatePath("/catalogue", "layout");
  return res;
}


export type IgnoreItem = { variantId: string; productId?: string; title: string; sku: string };

/** Remembers variants the person never wants to see in a sync again ("Ignore permanently"). Any member can. */
export async function ignoreVariants(items: IgnoreItem[]): Promise<{ ok: boolean; message?: string }> {
  if (!Array.isArray(items) || items.length === 0 || items.length > 200) return { ok: false, message: "Nothing to ignore." };
  const { supabase, workspace } = await requireWorkspace();
  const rows = items.filter((i) => i && typeof i.variantId === "string" && i.variantId.trim()).map((i) => ({
    workspace_id: workspace.id, shopify_variant_id: i.variantId.trim().slice(0, 200), shopify_product_id: i.productId ? String(i.productId).slice(0, 200) : null,
    title: String(i.title ?? "").slice(0, 300), sku: String(i.sku ?? "").slice(0, 200),
  }));
  if (rows.length === 0) return { ok: false, message: "Nothing to ignore." };
  const { error } = await supabase.from("shopify_ignored").upsert(rows, { onConflict: "workspace_id,shopify_variant_id", ignoreDuplicates: true });
  return error ? { ok: false, message: "That could not be saved. Please try again." } : { ok: true };
}

/** Puts variants back so a sync shows them again as normal products. */
export async function restoreVariants(variantIds: string[]): Promise<{ ok: boolean; message?: string }> {
  if (!Array.isArray(variantIds) || variantIds.length === 0 || variantIds.length > 200) return { ok: false, message: "Nothing to restore." };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("shopify_ignored").delete().eq("workspace_id", workspace.id).in("shopify_variant_id", variantIds.map(String));
  return error ? { ok: false, message: "That could not be saved. Please try again." } : { ok: true };
}

/**
 * Reads the products from the connected Shopify store for the same mapping and review steps the CSV uses. Nothing is saved here.
 * Only an Owner can read the stored connection (the database says so), so Members use the CSV for now.
 */
export async function loadShopifyFeed(includeIgnored = false): Promise<{ ok: boolean; message?: string; shop?: string; products?: FeedProduct[]; notes?: string[] }> {
  const { supabase, workspace } = await requireWorkspace();
  const conn = await supabase.from("shopify_connections").select("shop_domain").eq("workspace_id", workspace.id).maybeSingle();
  const shop = (conn.data as { shop_domain?: string } | null)?.shop_domain;
  if (!shop) return { ok: false, message: "Shopify is not connected. An Owner can connect it on the Workspace page." };
  try {
    const token = await accessTokenFor(supabase, workspace.id, shop);
    const feed = await fetchShopifyFeed(shop, token);
    if (feed.products.length === 0) return { ok: false, message: "No products were found in the store." };
    const notes: string[] = [];
    // Variants ignored for good are left out, unless the person asked to see them again (they are then marked).
    const ign = await supabase.from("shopify_ignored").select("shopify_variant_id").eq("workspace_id", workspace.id);
    const ignored = new Set(((ign.error ? [] : ign.data) as { shopify_variant_id: string }[]).map((r) => r.shopify_variant_id));
    let hidden = 0;
    const products: FeedProduct[] = [];
    for (const p of feed.products) {
      const variants = p.variants.filter((v) => {
        if (!v.shopifyId || !ignored.has(v.shopifyId)) return true;
        if (includeIgnored) { v.ignored = true; return true; }
        hidden++; return false;
      });
      if (variants.length > 0) products.push({ ...p, variants });
    }
    if (hidden > 0) notes.push(`${hidden} previously ignored product${hidden === 1 ? " was" : "s were"} left out. Tick “Include products I ignored before” on the Sync card to see them again.`);
    if (products.length === 0) return { ok: false, message: "Every product in the store is ignored. Tick “Include products I ignored before” to see them." };
    if (feed.truncated > 0) notes.push(`${feed.truncated} product${feed.truncated === 1 ? " has" : "s have"} more than 50 variants; only the first 50 of each were read.`);
    if (feed.capped) notes.push("The store has more than 5,000 products; only the first 5,000 were read.");
    return { ok: true, shop, products, notes };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "The products could not be read from Shopify." };
  }
}
