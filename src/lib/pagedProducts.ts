// Reads every product of a workspace, 1,000 at a time (the database returns at most 1,000 rows per request).
type Query = { range: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }> };
type Client = { from: (t: string) => { select: (cols: string) => { eq: (c: string, v: string) => { order: (c: string) => Query } } } };

export async function allProducts<T>(supabase: unknown, workspaceId: string, columns: string): Promise<T[] | null> {
  const db = supabase as Client;
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("products").select(columns).eq("workspace_id", workspaceId).order("id").range(from, from + 999);
    if (error) return null;
    const page = (data ?? []) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
    if (from > 100000) return out;
  }
}

/** Reads every row of a workspace-scoped table, 1,000 at a time. Returns null if a read fails. */
export async function allRows<T>(supabase: unknown, table: string, workspaceId: string, columns: string, orderBy = "id"): Promise<T[] | null> {
  const db = supabase as Client;
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).eq("workspace_id", workspaceId).order(orderBy).range(from, from + 999);
    if (error) return null;
    const page = (data ?? []) as T[];
    out.push(...page);
    if (page.length < 1000 || from > 100000) return out;
  }
}
