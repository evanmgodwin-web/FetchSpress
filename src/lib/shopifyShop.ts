// Pure helper, safe for the browser (no server-only imports).
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** "bitlounger", "BitLounger.myshopify.com" or a pasted store address all become "bitlounger.myshopify.com"; anything else is null. */
export function normalizeShop(input: string): string | null {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!s) return null;
  if (!s.includes(".")) s = `${s}.myshopify.com`;
  return SHOP_RE.test(s) ? s : null;
}
