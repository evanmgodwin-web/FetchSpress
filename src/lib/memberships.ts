const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A product can be in several categories at once (decision 156). One membership is a category, with or without one of its
 * subcategories. In forms a membership travels as "b:<category id>" (category only) or "s:<category id>:<subcategory id>".
 */
export type Membership = { categoryId: string; subcategoryId: string | null };
export type Named = { id: string; name: string };
export type SubNamed = Named & { category_id: string };

export const keyOf = (m: Membership): string => (m.subcategoryId ? `s:${m.categoryId}:${m.subcategoryId}` : `b:${m.categoryId}`);

export function fromKey(key: string): Membership | null {
  const p = key.split(":");
  if (p[0] === "b" && p.length === 2 && UUID_RE.test(p[1])) return { categoryId: p[1], subcategoryId: null };
  if (p[0] === "s" && p.length === 3 && UUID_RE.test(p[1]) && UUID_RE.test(p[2])) return { categoryId: p[1], subcategoryId: p[2] };
  return null;
}

/**
 * Reads the keys a form sent. Repeats are dropped, and a bare category is dropped when one of its subcategories is chosen too
 * (being in the subcategory already puts the product in the category).
 */
export function parseKeys(raw: unknown[]): { items: Membership[]; error?: string } {
  const seen = new Set<string>();
  const items: Membership[] = [];
  for (const r of raw) {
    const m = typeof r === "string" ? fromKey(r) : null;
    if (!m) return { items: [], error: "Choose categories from the list." };
    const k = keyOf(m);
    if (!seen.has(k)) { seen.add(k); items.push(m); }
  }
  const withSub = new Set(items.filter((m) => m.subcategoryId).map((m) => m.categoryId));
  return { items: items.filter((m) => m.subcategoryId || !withSub.has(m.categoryId)) };
}

/** The JSON the database function takes. */
export const toRpc = (items: Membership[]): { c: string; s: string | null }[] => items.map((m) => ({ c: m.categoryId, s: m.subcategoryId }));

export type Described = { key: string; category: string; subcategory: string | null; label: string };

/** Names for memberships, in the order the categories and subcategories are arranged ("System · NES"). Unknown ids are left out. */
export function describe(items: Membership[], categories: Named[], subcategories: SubNamed[]): Described[] {
  const catAt = new Map(categories.map((c, i): [string, number] => [c.id, i]));
  const subAt = new Map(subcategories.map((s, i): [string, number] => [s.id, i]));
  const cat = new Map(categories.map((c): [string, string] => [c.id, c.name]));
  const sub = new Map(subcategories.map((s): [string, string] => [s.id, s.name]));
  return items
    .filter((m) => cat.has(m.categoryId) && (!m.subcategoryId || sub.has(m.subcategoryId)))
    .sort((a, b) => (catAt.get(a.categoryId)! - catAt.get(b.categoryId)!) || ((a.subcategoryId ? subAt.get(a.subcategoryId)! : -1) - (b.subcategoryId ? subAt.get(b.subcategoryId)! : -1)))
    .map((m) => {
      const c = cat.get(m.categoryId)!; const s = m.subcategoryId ? sub.get(m.subcategoryId)! : null;
      return { key: keyOf(m), category: c, subcategory: s, label: s ? `${c} · ${s}` : c };
    });
}
