import { createHmac, timingSafeEqual } from "node:crypto";
export { normalizeShop } from "@/lib/shopifyShop";

/** Shopify's Admin API version this app talks to. */
export const SHOPIFY_API_VERSION = "2026-10";
/** Read-only: the app can look at products and nothing else. */
export const SHOPIFY_SCOPES = "read_products";

const b64 = (b: Buffer) => b.toString("base64url");
const mac = (value: string, secret: string) => b64(createHmac("sha256", secret).update(value).digest());
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** The short-lived cookie that carries one connect attempt (random state, workspace, store) from "start" to "callback", signed so it cannot be altered. */
export function signAttempt(a: { state: string; workspaceId: string; shop: string; exp: number }, secret: string): string {
  const body = b64(Buffer.from(JSON.stringify(a)));
  return `${body}.${mac(body, secret)}`;
}
export function readAttempt(cookie: string | undefined, secret: string, now = Date.now()): { state: string; workspaceId: string; shop: string } | null {
  if (!cookie) return null;
  const [body, sig] = cookie.split(".");
  if (!body || !sig || !same(sig, mac(body, secret))) return null;
  try {
    const a = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { state: string; workspaceId: string; shop: string; exp: number };
    return a.exp > now ? { state: a.state, workspaceId: a.workspaceId, shop: a.shop } : null;
  } catch { return null; }
}

/** Shopify signs every redirect back to us: hmac = HMAC-SHA256 (hex) of the other query parameters, sorted, using the app's secret. */
export function verifyShopifyHmac(params: URLSearchParams, secret: string): boolean {
  const given = params.get("hmac");
  if (!given) return false;
  const message = [...params.entries()].filter(([k]) => k !== "hmac").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
  const expected = createHmac("sha256", secret).update(message).digest("hex");
  return same(given.toLowerCase(), expected);
}

/** Order access is asked for only when sales import is wanted (decision 326). read_all_orders reaches past 60 days, and is only
 *  asked for once the Shopify app itself declares it (SHOPIFY_ALL_ORDERS=1), because asking for an undeclared scope fails. */
export const salesScopes = (allOrders: boolean) => `${SHOPIFY_SCOPES},read_orders${allOrders ? ",read_all_orders" : ""}`;

export function authorizeUrl(shop: string, clientId: string, redirectUri: string, state: string, scope: string = SHOPIFY_SCOPES): string {
  const q = new URLSearchParams({ client_id: clientId, scope, redirect_uri: redirectUri, state });
  return `https://${shop}/admin/oauth/authorize?${q.toString()}`;
}

/**
 * Shopify only accepts expiring access tokens for its Admin API (decision 149): an access token that lasts about an hour, and a
 * refresh token (about 90 days) that gets a new one. Both are kept together, encrypted, as one small JSON value.
 */
export type TokenBundle = { accessToken: string; expiresAt: number; refreshToken: string; refreshExpiresAt: number };

export function bundleFromResponse(body: { access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number }, now = Date.now()): TokenBundle | null {
  if (!body.access_token || !body.refresh_token || !body.expires_in) return null;
  return {
    accessToken: body.access_token, expiresAt: now + body.expires_in * 1000,
    refreshToken: body.refresh_token, refreshExpiresAt: now + (body.refresh_token_expires_in ?? 7776000) * 1000,
  };
}
/** True once the access token is expired or within two minutes of it. */
export const needsRefresh = (b: TokenBundle, now = Date.now(), marginMs = 120_000) => now >= b.expiresAt - marginMs;
export const refreshExpired = (b: TokenBundle, now = Date.now()) => now >= b.refreshExpiresAt;
export const packBundle = (b: TokenBundle) => JSON.stringify(b);
/** Null for anything that is not a bundle: an older, permanent token saved before this change is just a plain string. */
export function unpackBundle(saved: string): TokenBundle | null {
  try {
    const b = JSON.parse(saved) as Partial<TokenBundle>;
    return typeof b.accessToken === "string" && typeof b.refreshToken === "string" && typeof b.expiresAt === "number" && typeof b.refreshExpiresAt === "number" ? (b as TokenBundle) : null;
  } catch { return null; }
}

/** Asks the store for a quick health check: its name and how many products it has. */
export async function shopifyOverview(shop: string, token: string): Promise<{ name: string; products: number }> {
  const res = await fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query: "{ shop { name } productsCount { count } }" }),
    cache: "no-store",
  });
  if (!res.ok) {
    // Say what Shopify said (its reply never contains our secrets), so a refusal can be understood instead of guessed at.
    const said = (await res.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 240);
    const why = res.status === 401 ? "Shopify says the access token is not valid" : res.status === 403 ? "Shopify refused access" : `Shopify answered with an error`;
    throw new Error(`${why} (${res.status})${said ? `: ${said}` : ""}. If this keeps happening, disconnect and connect again.`);
  }
  const json = (await res.json()) as { data?: { shop?: { name?: string }; productsCount?: { count?: number } }; errors?: { message?: string }[] };
  if (json.errors?.length || !json.data?.shop) throw new Error(`Shopify could not answer: ${json.errors?.[0]?.message ?? "no data came back"}.`);
  return { name: json.data.shop.name ?? shop, products: json.data.productsCount?.count ?? 0 };
}
