import { AsyncLocalStorage } from "node:async_hooks";
import { logTiming, setStatsStore, timingMode, type CallStats } from "@/lib/timing";

// Server only (not for the middleware): keeps one tally of database calls per screen being rendered.
const store = new AsyncLocalStorage<CallStats>();
setStatsStore(store);

/**
 * Wraps a screen (a page or layout component) so its total render time and its database calls are logged once per load
 * (decision 142). `export default timedPage("orders list", OrdersPage)` changes nothing else about the screen.
 */
export function timedPage<T extends (...args: never[]) => Promise<unknown>>(name: string, screen: T): T {
  const run = screen as unknown as (...args: unknown[]) => Promise<unknown>;
  const wrapped = async (...args: unknown[]) => {
    if (timingMode() === "off") return run(...args);
    const stats: CallStats = { n: 0, ms: 0, max: 0, maxWhat: "" };
    const t0 = performance.now();
    try {
      return await store.run(stats, () => run(...args));
    } finally {
      logTiming({ kind: "page", name, ms: Math.round(performance.now() - t0), db: { n: stats.n, sumMs: stats.ms, maxMs: stats.max, slowest: stats.maxWhat } });
    }
  };
  return wrapped as unknown as T;
}
