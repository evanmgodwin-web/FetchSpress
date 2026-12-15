import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";
import { timedFetch } from "@/lib/timing";
import type { CookieToSet } from "./cookies";

/** Supabase client for Server Components, Server Actions and Route Handlers. Runs as the signed-in user (RLS applies). */
export async function createClient() {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    global: { fetch: timedFetch() }, // times every call (decision 142)
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, where cookies are read-only. The middleware refreshes the session instead.
        }
      },
    },
  });
}
