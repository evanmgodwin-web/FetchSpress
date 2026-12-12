"use client";

import { createBrowserClient } from "@supabase/ssr";

/** Supabase client for the browser (file uploads). Uses only the public key; the person's session cookie applies RLS. */
export function createBrowserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)?.trim();
  if (!url || !key) throw new Error("Supabase is not configured.");
  return createBrowserClient(url, key);
}
