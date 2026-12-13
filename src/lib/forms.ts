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

/** Problems found on a form, by the name of the field they belong to (decision 107). Only the first problem per field is kept. */
export type FieldErrors = Record<string, string>;

/**
 * Collects every failed check on a form so they can all be shown at once, on the fields, instead of stopping at the first.
 *   const c = new Check();  if (!name) c.add("name", "Enter a name.");  ...  c.failIfAny(here);
 */
export class Check {
  fields: FieldErrors = {};
  add(field: string, message: string): this { if (!(field in this.fields)) this.fields[field] = message; return this; }
  /** Adds the problem when a parsed value came back with an error message. */
  addIf(field: string, error?: string): this { if (error) this.add(field, error); return this; }
  get ok(): boolean { return Object.keys(this.fields).length === 0; }
  /** Redirects back with every problem, or does nothing when there are none. */
  failIfAny(path: string): void { if (!this.ok) failFields(path, this.fields); }
}

/**
 * Redirects back to a page with problems on several fields. The first message also goes in the usual error text, so a screen
 * that only shows the banner still says something; a form that saves in place shows each one on its own field.
 */
export function failFields(path: string, fields: FieldErrors): never {
  const first = Object.values(fields)[0] ?? "Check the highlighted fields.";
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}error=${encodeURIComponent(first)}&fields=${encodeURIComponent(JSON.stringify(fields))}`);
}
