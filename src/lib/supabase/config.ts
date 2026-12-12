// The Vercel + Supabase integration provides these. Only the public (anon / publishable) key is used in the app.
// The service-role key must never be read here: this code can end up in the browser bundle.

function read(): { url: string; key: string } {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  return { url, key };
}

/** A plain-words reason the Supabase settings cannot be used, or null when they look usable. */
export function getSupabaseConfigProblem(): string | null {
  const { url, key } = read();
  if (!url || !key) {
    return "Supabase is not connected yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in the Vercel project settings, then redeploy.";
  }
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    return "NEXT_PUBLIC_SUPABASE_URL is not a web address. It should look like https://abcdefgh.supabase.co (copy the Project URL from Supabase), then redeploy.";
  }
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
    return "NEXT_PUBLIC_SUPABASE_URL has extra text after the address. Use only the Project URL, for example https://abcdefgh.supabase.co with nothing after .co, then redeploy.";
  }
  if (/\s/.test(key) || key.length < 20) {
    return "NEXT_PUBLIC_SUPABASE_ANON_KEY does not look like a key. Copy the anon or publishable key from Supabase as one line, then redeploy.";
  }
  return null;
}

export function getSupabaseConfig(): { url: string; key: string } | null {
  if (getSupabaseConfigProblem() !== null) return null;
  const { url, key } = read();
  return { url, key };
}
