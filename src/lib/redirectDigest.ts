/** The address a framework redirect error points to, or null for any other error. Its digest reads NEXT_REDIRECT;<replace|push>;<url>;<status>; */
export function redirectTarget(e: unknown): string | null {
  const d = (e as { digest?: unknown } | null)?.digest;
  if (typeof d !== "string" || !d.startsWith("NEXT_REDIRECT;")) return null;
  const parts = d.replace(/;$/, "").split(";");
  return parts.length >= 4 ? parts.slice(2, -1).join(";") : null;
}

export type InPlaceResult = { ok: true; message: string | null; redirectTo: string | null } | { ok: false; error: string };

/** What a redirect means for a form saving in place: an error to show, a save that stays on this page, or a page to open. */
export function readRedirect(target: string, from: string): InPlaceResult | null {
  let url: URL;
  try { url = new URL(target, "http://local"); } catch { return null; }
  const error = url.searchParams.get("error");
  if (error) return { ok: false, error };
  const message = url.searchParams.get("ok");
  if (url.pathname === from) return { ok: true, message, redirectTo: null };
  return { ok: true, message, redirectTo: `${url.pathname}${url.search}` };
}
