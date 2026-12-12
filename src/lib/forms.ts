import { redirect } from "next/navigation";

export const text = (fd: FormData, key: string): string => String(fd.get(key) ?? "").trim();
export const textOrNull = (fd: FormData, key: string): string | null => text(fd, key) || null;

/** Parses an optional money amount typed by a person. Returns the number, null when blank, or an error message. */
export function parseMoney(raw: string, decimals: number, label: string): { value: number | null; error?: string } {
  const t = raw.replace(/[$,\s]/g, "");
  if (t === "") return { value: null };
  const re = new RegExp(`^\\d{1,9}(\\.\\d{1,${decimals}})?$`);
  if (!re.test(t)) return { value: null, error: `${label} must be a positive amount with at most ${decimals} decimal places.` };
  return { value: Number(t) };
}

export function parsePositive(raw: string, label: string): { value: number | null; error?: string } {
  const t = raw.trim();
  if (t === "") return { value: null };
  if (!/^\d{1,8}(\.\d{1,4})?$/.test(t) || Number(t) <= 0) return { value: null, error: `${label} must be a number greater than zero.` };
  return { value: Number(t) };
}

/** Turns a Postgres/PostgREST error into something a person can act on. */
export function friendlyDbError(error: { code?: string; message: string }, what: string): string {
  if (error.code === "23505") return `${what} conflicts with an existing record (duplicate).`;
  if (error.code === "23514") return `One of the values is not allowed. Check the numbers and codes you entered.`;
  if (error.code === "23503") return `A related record is missing or belongs to another workspace.`;
  if (error.code === "42501") return `You do not have permission to do that.`;
  // Never show raw database text to a person: it can reveal table and column names.
  console.error("Database error", error.code, error.message);
  return `${what} could not be saved. Please try again; if it keeps happening, contact support.`;
}

/** Redirects back to a page with an error message in the address (shown as an alert). */
export function failTo(path: string, message: string, kind: "error" | "ok" = "error"): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(message)}`);
}
