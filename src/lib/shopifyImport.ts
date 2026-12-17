// Shopify product import (decisions 33-35, 78): reads a Shopify "Products" CSV export and works out, for every
// variant, what the import would do. Pure functions, no database access, so the same code runs in the browser
// (review step) and is easy to test. The server re-checks everything before it writes.
import { parseCsv } from "@/lib/csv";

export type SourceKey = "title" | "sku" | "barcode" | "price" | "vendor" | "type" | "image" | "collection";
export type TargetKey = "name" | "sku" | "gtin" | "msrp" | "category" | "subcategory" | "image" | "notes" | "skip";

export const SOURCES: { key: SourceKey; label: string }[] = [
  { key: "title", label: "Title" },
  { key: "sku", label: "Variant SKU" },
  { key: "barcode", label: "Variant Barcode" },
  { key: "price", label: "Variant Price" },
  { key: "vendor", label: "Vendor" },
  { key: "type", label: "Type" },
  { key: "image", label: "Image Src" },
  { key: "collection", label: "Collections" }, // only when the products come from the store connection (decision 151)
];
export const TARGETS: { key: TargetKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "sku", label: "SKU" },
  { key: "gtin", label: "GTIN" },
  { key: "msrp", label: "MSRP" },
  { key: "category", label: "Category" },
  { key: "subcategory", label: "Subcategory" },
  { key: "image", label: "Product image" },
  { key: "notes", label: "Notes" },
  { key: "skip", label: "Do not import" },
];
export const DEFAULT_MAP: Record<SourceKey, TargetKey> = {
  title: "name", sku: "sku", barcode: "gtin", price: "msrp", vendor: "category", type: "subcategory", image: "image", collection: "skip",
};
/** Defaults for products read from the store: the first collection is the Category (decision 80b) and Vendor is left out, so Category is not mapped twice. */
export const SYNC_MAP: Record<SourceKey, TargetKey> = { ...DEFAULT_MAP, vendor: "skip", collection: "category" };

export type FeedVariant = { shopifyId?: string; ignored?: boolean; sku: string; barcode: string; price: string; cost: string; variantTitle: string; image: string };
export type FeedProduct = { shopifyId?: string; collection?: string; handle: string; title: string; vendor: string; type: string; status: string; image: string; variants: FeedVariant[] };

export const MAX_ROWS = 20000;

/** Position of each header we use (case-insensitive), or -1 when the file does not have it. */
function headerIndex(header: string[]) {
  const norm = header.map((h) => h.trim().toLowerCase());
  const at = (name: string) => norm.indexOf(name.toLowerCase());
  return {
    handle: at("Handle"), title: at("Title"), vendor: at("Vendor"), type: at("Type"), status: at("Status"),
    sku: at("Variant SKU"), barcode: at("Variant Barcode"), price: at("Variant Price"),
    cost: at("Cost per item"), image: at("Image Src"), variantImage: at("Variant Image"), opt1: at("Option1 Value"), opt2: at("Option2 Value"), opt3: at("Option3 Value"),
  };
}

/** Turns CSV text into products with their variants. Error text is ready to show to a person. */
export function readShopifyCsv(csv: string): { products: FeedProduct[]; error?: string } {
  const table = parseCsv(csv);
  if (table.length === 0) return { products: [], error: "That file is empty." };
  const ix = headerIndex(table[0]);
  if (ix.title < 0 || ix.sku < 0 || ix.handle < 0) {
    return { products: [], error: "This does not look like a Shopify products export. In Shopify open Products, choose Export, pick All products and the CSV for Excel, Numbers or other spreadsheet programs, then upload that file." };
  }
  if (table.length - 1 > MAX_ROWS) return { products: [], error: `That file has more than ${MAX_ROWS.toLocaleString("en-US")} rows. Split it into smaller files.` };
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const byHandle = new Map<string, FeedProduct>();
  const order: FeedProduct[] = [];
  for (const r of table.slice(1)) {
    const handle = cell(r, ix.handle);
    if (!handle) continue;
    let p = byHandle.get(handle);
    const title = cell(r, ix.title);
    if (!p) {
      p = { handle, title, vendor: cell(r, ix.vendor), type: cell(r, ix.type), status: (cell(r, ix.status) || "active").toLowerCase(), image: "", variants: [] };
      byHandle.set(handle, p);
      order.push(p);
    } else if (title && !p.title) {
      Object.assign(p, { title, vendor: cell(r, ix.vendor), type: cell(r, ix.type), status: (cell(r, ix.status) || "active").toLowerCase() });
    }
    const img = cell(r, ix.image);
    if (img && !p.image) p.image = img; // the first picture listed is the product's main picture
    const sku = cell(r, ix.sku), price = cell(r, ix.price), barcode = cell(r, ix.barcode);
    // Extra rows that only carry another image or tag have no SKU, price or barcode: they are not variants.
    if (!sku && !price && !barcode && p.variants.length > 0) continue;
    if (!sku && !price && !barcode && !title) continue;
    const opts = [cell(r, ix.opt1), cell(r, ix.opt2), cell(r, ix.opt3)].filter((o) => o && o.toLowerCase() !== "default title");
    p.variants.push({ sku, barcode, price, cost: cell(r, ix.cost), variantTitle: opts.join(" / "), image: cell(r, ix.variantImage) });
  }
  const products = order.filter((p) => p.variants.length > 0);
  if (products.length === 0) return { products, error: "No products were found in that file." };
  return { products };
}

// ---- value rules (same as the product form and the database) ----

export function gtinValid(g: string): boolean {
  if (!/^\d+$/.test(g) || ![8, 12, 13, 14].includes(g.length)) return false;
  let t = 0;
  for (let i = 1; i < g.length; i++) t += Number(g[g.length - 1 - i]) * (i % 2 ? 3 : 1);
  return (10 - (t % 10)) % 10 === Number(g[g.length - 1]);
}

/** A price such as "24.99" with at most 2 decimals (never rounded silently). Blank is allowed and gives null. */
export function readPrice(raw: string): { value: number | null; error?: string } {
  const s = raw.trim();
  if (!s) return { value: null };
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return { value: null, error: "Price could not be read, so MSRP is left blank." };
  return { value: Number(s) };
}

/** Only images on Shopify's own image host are downloaded (the server fetches them), so a file cannot make the server visit other sites. */
export function shopifyImageUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || u.hostname !== "cdn.shopify.com" || u.username || u.password || u.port) return null;
    return u.toString();
  } catch { return null; }
}

// ---- the review ----

export type Existing = { id: string; shopifyVariantId?: string | null; sku: string; name: string; gtin: string | null; msrp: number | null; categoryName: string; subcategoryName: string;
  /** Every category the product is in, by name (decision 156). When absent, the single pair above is used. */
  memberships?: { category: string; subcategory: string }[]; hasImage: boolean };
export type Lookups = { categories: { id: string; name: string }[]; subcategories: { id: string; name: string; category_id: string }[] };
export type Options = { map: Record<SourceKey, TargetKey>; variants: "each" | "first"; create: boolean; update: boolean; drafts: boolean };
export type Issue = { level: "err" | "warn" | "info"; text: string };
export type ReviewRow = {
  key: string; handle: string; sku: string; name: string; gtin: string; msrp: number | null; category: string; subcategory: string; notes: string; image: string;
  cost: string; variantId?: string; productId?: string; ignored?: boolean; issues: Issue[]; status: "new" | "update" | "same" | "err" | "skip"; changes: string[]; existingId?: string;
};

export function mapErrors(map: Record<SourceKey, TargetKey>): string[] {
  const used = Object.values(map).filter((t) => t !== "skip");
  const errs: string[] = [];
  if (!used.includes("name")) errs.push("Map a Shopify field to Name.");
  if (!used.includes("sku")) errs.push("Map a Shopify field to SKU.");
  for (const t of TARGETS.slice(0, -1)) if (used.filter((u) => u === t.key).length > 1) errs.push(`${t.label} is mapped more than once.`);
  return errs;
}

const lc = (s: string) => s.toLowerCase();

export function buildReview(feed: FeedProduct[], opt: Options, existing: Existing[], lookups: Lookups): ReviewRow[] {
  const inverse: Partial<Record<TargetKey, SourceKey>> = {};
  for (const [src, t] of Object.entries(opt.map) as [SourceKey, TargetKey][]) if (t !== "skip") inverse[t] = src;
  const bySku = new Map(existing.map((e) => [lc(e.sku), e]));
  const byVariant = new Map(existing.filter((e) => e.shopifyVariantId).map((e) => [e.shopifyVariantId as string, e]));
  const catByName = new Map(lookups.categories.map((c) => [lc(c.name), c]));
  const seen = new Set<string>();
  const rows: ReviewRow[] = [];
  for (const p of feed) {
    if (p.status !== "active" && !opt.drafts) continue;
    const variants = opt.variants === "first" ? p.variants.slice(0, 1) : p.variants;
    variants.forEach((v, idx) => {
      const title = p.title + (opt.variants === "each" && v.variantTitle ? " – " + v.variantTitle : "");
      const src: Record<SourceKey, string> = { title, sku: v.sku, barcode: v.barcode, price: v.price, vendor: p.vendor, type: p.type, image: v.image || p.image, collection: p.collection ?? "" };
      const val: Partial<Record<TargetKey, string>> = {};
      for (const [t, s] of Object.entries(inverse) as [TargetKey, SourceKey][]) val[t] = src[s].trim();
      const issues: Issue[] = [];
      const sku = val.sku ?? "";
      const name = val.name ?? "";
      if (!sku) issues.push({ level: "err", text: "No SKU. Add one in Shopify and export again." });
      else if (seen.has(lc(sku))) issues.push({ level: "err", text: "Same SKU as a row above (SKUs ignore capital letters)." });
      if (sku) seen.add(lc(sku));
      if (!name) issues.push({ level: "err", text: "No name." });
      let gtin = val.gtin ?? "";
      // Shopify exports barcodes that Excel may have turned into 1.23E+12; those cannot be trusted.
      if (gtin && !gtinValid(gtin)) { issues.push({ level: "warn", text: "Barcode is not a valid GTIN, so it is imported blank." }); gtin = ""; }
      let msrp: number | null = null;
      if (val.msrp) { const q = readPrice(val.msrp); if (q.error) issues.push({ level: "warn", text: q.error }); else msrp = q.value; }
      let category = val.category ?? "";
      let subcategory = val.subcategory ?? "";
      const cat = category ? catByName.get(lc(category)) : undefined;
      if (category && !cat) {
        if (opt.create) issues.push({ level: "info", text: `New category “${category}” will be created.` });
        else { issues.push({ level: "warn", text: `Category “${category}” does not exist, so it is left blank.` }); category = ""; }
      }
      if (subcategory && !category) { issues.push({ level: "warn", text: `Subcategory “${subcategory}” needs a category, so it is left blank.` }); subcategory = ""; }
      else if (subcategory) {
        const sub = cat && lookups.subcategories.find((s) => s.category_id === cat.id && lc(s.name) === lc(subcategory));
        if (!sub) {
          if (opt.create) issues.push({ level: "info", text: `New subcategory “${subcategory}” under ${category} will be created.` });
          else { issues.push({ level: "warn", text: `Subcategory “${subcategory}” does not exist, so it is left blank.` }); subcategory = ""; }
        }
      }
      let image = val.image ?? "";
      if (image && !shopifyImageUrl(image)) { issues.push({ level: "warn", text: "The image address is not a Shopify image link, so no image is imported." }); image = ""; }
      const row: ReviewRow = {
        key: `${p.handle}#${idx}`, handle: p.handle, sku, name, gtin, msrp, category, subcategory, notes: val.notes ?? "", image,
        cost: v.cost, variantId: v.shopifyId, productId: p.shopifyId, ignored: v.ignored, issues, status: "new", changes: [],
      };
      // The Shopify link is checked first (so a SKU changed in Shopify updates the product instead of creating a copy), then the SKU.
      const linked = v.shopifyId ? byVariant.get(v.shopifyId) : undefined;
      const ex = linked ?? (sku ? bySku.get(lc(sku)) : undefined);
      if (ex && !issues.some((i) => i.level === "err")) {
        row.existingId = ex.id;
        const ch: string[] = [];
        if (linked && sku && lc(sku) !== lc(ex.sku)) ch.push("SKU");
        if (v.shopifyId && !ex.shopifyVariantId) ch.push("Shopify link"); // first sync of a product that was imported before links existed
        if (name && name !== ex.name) ch.push("Name");
        if (gtin && gtin !== (ex.gtin ?? "")) ch.push("GTIN");
        if (msrp !== null && msrp !== ex.msrp) ch.push("MSRP");
        // An import only ever adds a category; it never takes one away (decision 156). So it is a change only when the product is not already in it.
        const mine = ex.memberships ?? (ex.categoryName ? [{ category: ex.categoryName, subcategory: ex.subcategoryName }] : []);
        if (category && !mine.some((m) => lc(m.category) === lc(category))) ch.push("Category");
        if (subcategory && !mine.some((m) => lc(m.category) === lc(category) && lc(m.subcategory) === lc(subcategory))) ch.push("Subcategory");
        if (image && !ex.hasImage) ch.push("Image"); // an existing image is never replaced
        row.changes = ch;
        row.status = !opt.update ? "skip" : ch.length ? "update" : "same";
        if (!opt.update) issues.push({ level: "info", text: "Already in the catalogue. Updating is turned off." });
      }
      if (issues.some((i) => i.level === "err")) row.status = "err";
      rows.push(row);
    });
  }
  return rows;
}

export const willImport = (r: ReviewRow, excluded: Record<string, true>) => !excluded[r.key] && (r.status === "new" || r.status === "update");
