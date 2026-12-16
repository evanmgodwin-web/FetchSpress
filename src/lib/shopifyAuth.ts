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

export function authorizeUrl(shop: string, clientId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: clientId, scope: SHOPIFY_SCOPES, redirect_uri: redirectUri, state });
  return `https://${shop}/admin/oauth/authorize?${q.toString()}`;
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
