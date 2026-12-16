import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspace } from "@/lib/workspace";
import { encryptSecret } from "@/lib/secretBox";
import { SHOPIFY_SCOPES, normalizeShop, readAttempt, verifyShopifyHmac } from "@/lib/shopifyAuth";

export const dynamic = "force-dynamic";

function originOf(request: NextRequest): string {
  const h = request.headers;
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? request.nextUrl.host}`;
}

// Step 2 of "Connect Shopify" (decision 148): Shopify sends the person back with a one-time code. We check that the visit is
// genuinely Shopify's answer to the attempt this person started, swap the code for an access token, and save it encrypted.
export async function GET(request: NextRequest) {
  const origin = originOf(request);
  const done = (kind: "error" | "ok", message: string) => {
    const res = NextResponse.redirect(`${origin}/workspace?${kind}=${encodeURIComponent(message)}`);
    res.cookies.set("fs_shopify_attempt", "", { path: "/api/shopify", maxAge: 0 });
    return res;
  };
  const { supabase } = await requireWorkspace();
  const clientId = (process.env.SHOPIFY_CLIENT_ID ?? "").trim();
  const secret = (process.env.SHOPIFY_CLIENT_SECRET ?? "").trim();
  const params = request.nextUrl.searchParams;
  if (!clientId || !secret) return done("error", "Shopify is not set up on this server yet.");
  if (params.get("error") || !params.get("code")) return done("error", "Shopify did not finish connecting. Try again, and choose Install when Shopify asks.");

  const attempt = readAttempt(request.cookies.get("fs_shopify_attempt")?.value, secret);
  const shop = normalizeShop(params.get("shop") ?? "");
  if (!verifyShopifyHmac(params, secret) || !attempt || !shop || shop !== attempt.shop || params.get("state") !== attempt.state) {
    return done("error", "That connection attempt could not be verified (it may have expired). Start again from the Workspace page.");
  }

  const tokenRes = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: secret, code: params.get("code") }), cache: "no-store",
  });
  if (!tokenRes.ok) return done("error", "Shopify would not give out access. Check that the app is installed on this store, then try again.");
  const body = (await tokenRes.json()) as { access_token?: string; scope?: string };
  if (!body.access_token) return done("error", "Shopify did not return an access token. Try again.");
  const granted = (body.scope ?? "").split(",").map((s) => s.trim());
  if (!SHOPIFY_SCOPES.split(",").every((s) => granted.includes(s))) return done("error", "Shopify did not grant permission to read products. Try again and approve the access it asks for.");

  let encrypted: string;
  try { encrypted = encryptSecret(body.access_token); } catch { return done("error", "Shopify is not fully set up on this server (the token key is missing or wrong)."); }
  const saved = await supabase.rpc("shopify_save_connection", { p_workspace_id: attempt.workspaceId, p_shop: shop, p_token: encrypted, p_scopes: granted.join(",") });
  if (saved.error) return done("error", saved.error.code === "42501" ? "Only an Owner can connect Shopify." : "The connection could not be saved. Try again.");
  return done("ok", `Connected to ${shop}. Use "Check connection" to see what the app can read.`);
}
