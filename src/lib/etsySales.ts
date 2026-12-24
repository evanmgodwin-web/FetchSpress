// Etsy's "Order Items" download (decision 284): one row per item sold. Read in the browser, so buyer names and addresses
// in the file are never sent anywhere; only the fields of SaleRow leave this function. Columns are found by name.
import { parseCsv } from "@/lib/csv";

export type SaleRow = { line_id: string; order_ref: string; sold_on: string; quantity: number; revenue: number; currency: string; listing_id: string; variation: string; title: string; sku: string };
export type SalesFile = { rows: SaleRow[]; skipped: number; error?: string };

export const MAX_SALE_ROWS = 50000;
const NEEDED = ["sale date", "item name", "quantity", "price", "currency", "transaction id", "listing id"];

/** Etsy writes dates as MM/DD/YY (or MM/DD/YYYY). Returns YYYY-MM-DD, or "" when it is not a real date. */
export function etsyDate(v: string): string {
  const t = v.trim();
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (!us && !iso) return "";
  const y = us ? (us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3])) : Number(iso![1]);
  const m = Number(us ? us[1] : iso![2]), d = Number(us ? us[2] : iso![3]);
  const out = new Date(Date.UTC(y, m - 1, d));
  return out.getUTCMonth() === m - 1 && out.getUTCDate() === d ? out.toISOString().slice(0, 10) : "";
}

const amount = (v: string) => { const t = v.replace(/[,\s$€£]/g, ""); return t === "" ? 0 : Number(t); };
const plain = (v: string) => v.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();

export function readEtsySales(csv: string): SalesFile {
  const table = parseCsv(csv);
  if (table.length === 0) return { rows: [], skipped: 0, error: "That file is empty." };
  const head = table[0].map((h) => h.trim().toLowerCase());
  if (NEEDED.some((n) => !head.includes(n))) return { rows: [], skipped: 0, error: "This is not Etsy's Order Items file. In Shop Manager open Settings, Options, Download Data, choose Order Items, and upload that CSV." };
  if (table.length - 1 > MAX_SALE_ROWS) return { rows: [], skipped: 0, error: "That file is too large. Download one month or one year at a time." };
  const rows: SaleRow[] = [];
  let skipped = 0;
  for (const r of table.slice(1)) {
    const cell = (name: string) => { const i = head.indexOf(name); return i < 0 ? "" : (r[i] ?? "").trim(); };
    const line_id = cell("transaction id"), listing_id = cell("listing id"), sold_on = etsyDate(cell("sale date"));
    const quantity = Number(cell("quantity")), price = amount(cell("price")), discount = Math.abs(amount(cell("discount amount")));
    const currency = cell("currency").toUpperCase();
    if (!line_id || !listing_id || !sold_on || !Number.isInteger(quantity) || quantity <= 0 || !(price >= 0) || !(discount >= 0) || !/^[A-Z]{3}$/.test(currency)) { skipped++; continue; }
    // Item sales after discounts; shipping and tax are not revenue here.
    const revenue = Math.max(0, Math.round((price * quantity - discount) * 100) / 100);
    rows.push({ line_id, order_ref: cell("order id"), sold_on, quantity, revenue, currency, listing_id, variation: plain(cell("variations")), title: plain(cell("item name")), sku: cell("sku") });
  }
  return { rows, skipped };
}
