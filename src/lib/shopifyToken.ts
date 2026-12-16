import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "@/lib/secretBox";
import { bundleFromResponse, needsRefresh, packBundle, refreshExpired, unpackBundle, type TokenBundle } from "@/lib/shopifyAuth";

const OLD_KIND = "This connection uses an older kind of access that Shopify no longer accepts. Disconnect and connect again.";

async function tokenRequest(shop: string, params: Record<string, string>): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params).toString(), cache: "no-store",
  });
  return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}
const asShopifyBody = (b: Record<string, unknown>) => b as { access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number; scope?: string };

/** Swaps the one-time code for an EXPIRING access token plus a refresh token (expiring=1, decision 149). */
export async function exchangeCode(shop: string, clientId: string, clientSecret: string, code: string): Promise<{ bundle: TokenBundle; scope: string } | { error: string }> {
  const r = await tokenRequest(shop, { client_id: clientId, client_secret: clientSecret, code, expiring: "1" });
  if (!r.ok) return { error: "Shopify would not give out access. Check that the app is installed on this store, then try again." };
  const body = asShopifyBody(r.body);
  const bundle = bundleFromResponse(body);
  if (!bundle) return { error: "Shopify did not return an expiring access token, so the connection could not be saved. Try again." };
  return { bundle, scope: body.scope ?? "" };
}

async function refresh(shop: string, clientId: string, clientSecret: string, b: TokenBundle): Promise<TokenBundle> {
  const r = await tokenRequest(shop, { client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: b.refreshToken });
  const next = r.ok ? bundleFromResponse(asShopifyBody(r.body)) : null;
  if (!next) throw new Error("Shopify would not renew the access (the connection may have been removed in Shopify). Disconnect and connect again.");
  return next;
}

/**
 * A usable access token for the workspace's store: the saved one, or a freshly renewed one when it is about to expire
 * (the renewed pair is saved again, encrypted). If another request renewed at the same moment, theirs is used.
 */
export async function accessTokenFor(supabase: SupabaseClient, workspaceId: string, shop: string): Promise<string> {
  const read = async () => {
    const r = await supabase.rpc("shopify_connection_secret", { p_workspace_id: workspaceId });
    if (r.error || !r.data) throw new Error(r.error?.code === "42501" ? "Only an Owner can use the Shopify connection." : "The saved connection could not be read. Disconnect and connect again.");
    const stored = String(r.data);
    return { stored, bundle: unpackBundle(decryptSecret(stored)) };
  };
  let { stored, bundle } = await read();
  if (!bundle) throw new Error(OLD_KIND);
  if (!needsRefresh(bundle)) return bundle.accessToken;
  if (refreshExpired(bundle)) throw new Error("The Shopify connection has been idle too long and has expired. Disconnect and connect again.");
  const clientId = (process.env.SHOPIFY_CLIENT_ID ?? "").trim(), secret = (process.env.SHOPIFY_CLIENT_SECRET ?? "").trim();
  if (!clientId || !secret) throw new Error("Shopify is not set up on this server yet.");
  const next = await refresh(shop, clientId, secret, bundle);
  const saved = await supabase.rpc("shopify_update_token", { p_workspace_id: workspaceId, p_expected: stored, p_token: encryptSecret(packBundle(next)) });
  if (saved.error) throw new Error("The renewed Shopify access could not be saved. Try again.");
  if (saved.data === false) { // someone else renewed first: use what they saved
    ({ stored, bundle } = await read());
    if (!bundle) throw new Error(OLD_KIND);
    return bundle.accessToken;
  }
  return next.accessToken;
}
