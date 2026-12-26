import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { requireWorkspace } from "@/lib/workspace";
import { authorizeUrl, normalizeShop, salesScopes, signAttempt } from "@/lib/shopifyAuth";

export const dynamic = "force-dynamic";

/** The address this app is reached at, as the browser sees it (Shopify must have exactly this + /api/shopify/callback on file). */
function originOf(request: NextRequest): string {
  const h = request.headers;
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? request.nextUrl.host}`;
}
const back = (origin: string, kind: "error" | "ok", message: string) => NextResponse.redirect(`${origin}/workspace?${kind}=${encodeURIComponent(message)}`);

// Step 1 of "Connect Shopify" (decision 148): an Owner names the store, and is sent to Shopify to approve read-only access to products.
export async function GET(request: NextRequest) {
  const origin = originOf(request);
  const { supabase, user, workspace } = await requireWorkspace();
  const role = await supabase.from("workspace_members").select("role").eq("workspace_id", workspace.id).eq("user_id", user.id).maybeSingle();
  if ((role.data as { role?: string } | null)?.role !== "owner") return back(origin, "error", "Only an Owner can connect Shopify.");
  const shop = normalizeShop(request.nextUrl.searchParams.get("shop") ?? "");
  if (!shop) return back(origin, "error", "Enter your store's Shopify address, for example your-store.myshopify.com.");
  const clientId = (process.env.SHOPIFY_CLIENT_ID ?? "").trim();
  const secret = (process.env.SHOPIFY_CLIENT_SECRET ?? "").trim();
  if (!clientId || !secret || !(process.env.SHOPIFY_TOKEN_KEY ?? "").trim()) return back(origin, "error", "Shopify is not set up on this server yet. The setup steps for the three Shopify settings are in the requirements notes.");

  // Reconnecting keeps order access that was already given.
  const had = await supabase.from("shopify_connections").select("scopes").eq("workspace_id", workspace.id).maybeSingle();
  const sales = request.nextUrl.searchParams.get("sales") === "1" || ((had.data as { scopes?: string } | null)?.scopes ?? "").includes("read_orders");
  const scope = sales ? salesScopes((process.env.SHOPIFY_ALL_ORDERS ?? "").trim() === "1") : undefined;

  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(shop, clientId, `${origin}/api/shopify/callback`, state, scope));
  res.cookies.set("fs_shopify_attempt", signAttempt({ state, workspaceId: workspace.id, shop, exp: Date.now() + 10 * 60 * 1000 }, secret), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/api/shopify", maxAge: 600,
  });
  return res;
}
