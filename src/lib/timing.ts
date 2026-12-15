/*
 * Timing logs (backlog 38, decision 142): where the time goes when a screen loads, visible in the Vercel logs.
 *
 * What gets logged (one JSON line each, search the Vercel logs for "fs-timing"):
 *   {"t":"fs-timing","kind":"page","name":"orders list","ms":412,"db":{"n":7,"sumMs":360,"maxMs":190,"slowest":"GET db/orders_list"}}
 *       one line per screen that is rendered: how long it took in total, how many database calls it made, the sum of their times
 *       (calls that run side by side overlap, so the sum can be larger than the total), and the slowest one.
 *   {"t":"fs-timing","kind":"db","what":"GET db/products","ms":850,"status":200}
 *       any single database / sign-in / file-storage call slower than 300 ms, on its own line.
 *   {"t":"fs-timing","kind":"middleware","path":"/orders","ms":240}
 *       the sign-in check that runs before every screen, when it takes longer than 150 ms.
 * Times are until the answer starts arriving. Set TIMING_LOGS=off to stop logging, or TIMING_LOGS=verbose to log every call.
 * This file is safe to load in the middleware (it has no Node-only imports); the per-screen totals live in timingPage.ts.
 */

export type CallStats = { n: number; ms: number; max: number; maxWhat: string };
type StatsStore = { getStore(): CallStats | undefined };
type TimingMode = "off" | "slow" | "verbose";

export const SLOW_CALL_MS = 300;
export const SLOW_MIDDLEWARE_MS = 150;

export function timingMode(): TimingMode {
  const v = (process.env.TIMING_LOGS ?? "").trim().toLowerCase();
  if (v === "off" || v === "0" || v === "false") return "off";
  return v === "verbose" ? "verbose" : "slow";
}

export function logTiming(fields: Record<string, unknown>) {
  console.log(JSON.stringify({ t: "fs-timing", ...fields }));
}

/** A short readable name for a call, from its method and address: "GET db/products", "POST rpc/search_products", "GET auth/user". */
export function callLabel(method: string, url: string): string {
  let path = url;
  try { path = new URL(url).pathname; } catch { /* a relative address: use it as it is */ }
  const parts = path.split("/").filter(Boolean);
  let what: string;
  if (parts[0] === "rest" && parts[2] === "rpc") what = `rpc/${parts[3] ?? ""}`;
  else if (parts[0] === "rest") what = `db/${parts[2] ?? ""}`;
  else if (parts[0] === "auth") what = `auth/${parts[2] ?? ""}`;
  else if (parts[0] === "storage") what = `storage/${parts.slice(2, 4).join("/")}`;
  else what = parts.slice(0, 3).join("/");
  return `${method.toUpperCase()} ${what}`;
}

/** The place where per-screen totals are collected (set by timingPage.ts); calls add themselves to the screen they belong to. */
export function setStatsStore(store: StatsStore) { (globalThis as { __fsStatsStore?: StatsStore }).__fsStatsStore = store; }
function currentStats(): CallStats | undefined { return (globalThis as { __fsStatsStore?: StatsStore }).__fsStatsStore?.getStore(); }

/** A fetch that times every call. Pass it to the Supabase clients as their `global.fetch`. */
export function timedFetch(base?: typeof fetch): typeof fetch {
  const inner: typeof fetch = base ?? ((input, init) => fetch(input, init));
  return async (input, init) => {
    const mode = timingMode();
    if (mode === "off") return inner(input, init);
    const t0 = performance.now();
    let status = 0;
    try {
      const res = await inner(input, init);
      status = res.status;
      return res;
    } finally {
      const ms = Math.round(performance.now() - t0);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
      const what = callLabel(method, url);
      const s = currentStats();
      if (s) { s.n += 1; s.ms += ms; if (ms >= s.max) { s.max = ms; s.maxWhat = what; } }
      if (mode === "verbose" || ms >= SLOW_CALL_MS) logTiming({ kind: "db", what, ms, status });
    }
  };
}
