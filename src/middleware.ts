import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import type { CookieToSet } from "@/lib/supabase/cookies";
import { SLOW_MIDDLEWARE_MS, logTiming, timedFetch, timingMode } from "@/lib/timing";

// Keeps the Supabase session fresh and sends signed-out visitors to /login.
export async function middleware(request: NextRequest) {
  const config = getSupabaseConfig();
  if (!config) return NextResponse.next({ request }); // pages show a setup message

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    global: { fetch: timedFetch() },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getUser() re-validates the token with Supabase Auth; do not replace it with getSession() here.
  let user: { id: string } | null = null;
  const t0 = performance.now();
  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
  } catch (e) {
    // Supabase could not be reached: treat the visitor as signed out instead of failing the whole page.
    console.error("Middleware could not check the session", e instanceof Error ? e.message : e);
  }

  const path = request.nextUrl.pathname;
  const authMs = Math.round(performance.now() - t0);
  if (timingMode() === "verbose" || (timingMode() === "slow" && authMs >= SLOW_MIDDLEWARE_MS)) logTiming({ kind: "middleware", path, ms: authMs });
  // /capture/<link> is the phone page behind a carton-photo QR code: it works without signing in (decision 69).
  const isPublic = path === "/login" || path.startsWith("/auth/") || path.startsWith("/capture/");
  const redirectTo = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (!user && !isPublic) return redirectTo("/login");
  if (user && path === "/login") return redirectTo("/");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
