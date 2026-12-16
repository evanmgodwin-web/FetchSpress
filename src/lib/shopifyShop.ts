// Pure helper, safe for the browser (no server-only imports).
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/**
 * "bitlounger", "BitLounger.myshopify.com", a pasted store address, or a pasted admin address such as
 * "https://admin.shopify.com/store/bitlounger/products" all become "bitlounger.myshopify.com"; anything else (a store's own
 * public website, for example) is null.
 */
export function normalizeShop(input: string): string | null {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, "");
  const admin = s.match(/^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) return `${admin[1]}.myshopify.com`;
  s = s.replace(/\/.*$/, "");
  if (!s) return null;
  if (!s.includes(".")) s = `${s}.myshopify.com`;
  return SHOP_RE.test(s) ? s : null;
}

/** What to tell someone whose entry is not a Shopify store address. */
export const SHOP_HELP = "That is not a Shopify address. Use the one ending in .myshopify.com (Shopify admin, Settings, Domains), or paste your Shopify admin address.";
