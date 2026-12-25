/** The address a framework redirect error points to, or null for any other error. Its digest reads NEXT_REDIRECT;<replace|push>;<url>;<status>; */
export function redirectTarget(e: unknown): string | null {
  const d = (e as { digest?: unknown } | null)?.digest;
  if (typeof d !== "string" || !d.startsWith("NEXT_REDIRECT;")) return null;
  const parts = d.replace(/;$/, "").split(";");
  return parts.length >= 4 ? parts.slice(2, -1).join(";") : null;
}

export type InPlaceResult = { ok: true; message: string | null; redirectTo: string | null } | { ok: false; error: string; fields?: Record<string, string>; ask?: import("@/lib/passedDates").Ask };

/** The per-field problems carried in a redirect's "fields" value (decision 107), or undefined when there are none or it is not valid. */
export function readFields(raw: string | null): Record<string, string> | undefined {
  if (!raw) return undefined;
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== "object" || Array.isArray(o)) return undefined;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>).slice(0, 30)) if (typeof v === "string" && v) out[k.slice(0, 80)] = v.slice(0, 300);
    return Object.keys(out).length ? out : undefined;
  } catch { return undefined; }
}

/** What a redirect means for a form saving in place: an error to show, a save that stays on this page, or a page to open. */
export function readRedirect(target: string, from: string): InPlaceResult | null {
  let url: URL;
  try { url = new URL(target, "http://local"); } catch { return null; }
  const error = url.searchParams.get("error");
  if (error) { const fields = readFields(url.searchParams.get("fields")); return fields ? { ok: false, error, fields } : { ok: false, error }; }
  const message = url.searchParams.get("ok");
  if (url.pathname === from) return { ok: true, message, redirectTo: null };
  return { ok: true, message, redirectTo: `${url.pathname}${url.search}` };
}
