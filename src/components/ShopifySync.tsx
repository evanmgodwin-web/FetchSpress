"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ignoreVariants } from "@/app/(app)/catalogue/import/actions";
import { checkNewProducts, syncSales } from "@/app/(app)/workspace/shopify-sync-actions";
import type { NewProduct } from "@/lib/shopifySales";

async function readAllSales(progress: (changed: number) => void): Promise<{ added: number; updated: number; error?: string }> {
  let added = 0, updated = 0;
  let next: { cursor: string; startedAt: string } | null = null;
  do {
    const step: Awaited<ReturnType<typeof syncSales>> = await syncSales(next);
    if (!step.ok) return { added, updated, error: step.error };
    added += step.added; updated += step.updated; next = step.next;
    progress(added + updated);
  } while (next);
  return { added, updated };
}

/** Runs the daily check in the background when Home is opened. Says nothing unless there is something to show. */
export function DailyShopifyCheck({ products, sales }: { products: boolean; sales: boolean }) {
  const router = useRouter();
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || (!products && !sales)) return;
    ran.current = true;
    void (async () => {
      try {
        if (products) await checkNewProducts();
        if (sales) await readAllSales(() => {});
        router.refresh();
      } catch { /* the next visit tries again */ }
    })();
  }, [products, sales, router]);
  return null;
}

/** Home: products that are in the store and not yet in the catalogue (decision 326). */
export function NewShopifyProducts({ products, checked }: { products: NewProduct[]; checked: string }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = products.filter((p) => !hidden.includes(p.id));
  if (shown.length === 0) return null;
  async function ignore(p: NewProduct) {
    setProblem(null);
    const r = await ignoreVariants(p.variants.map((v) => ({ variantId: v.id, productId: p.id, title: p.title, sku: v.sku })));
    if (!r.ok) { setProblem(r.message ?? "That could not be saved."); return; }
    setHidden((h) => [...h, p.id]);
    router.refresh();
  }
  return (
    <section className="card" style={{ marginBottom: 16 }}>
      <header className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div><h3 style={{ margin: 0 }}>{shown.length} new {shown.length === 1 ? "product" : "products"} in Shopify</h3><span className="muted small">{checked}. Nothing is added until you choose.</span></div>
        <Link className="btn primary" href="/catalogue/import">Review and add</Link>
      </header>
      {problem && <div className="errs" role="alert">{problem}</div>}
      {shown.slice(0, 5).map((p) => (
        <div key={p.id} className="row" style={{ gap: 12, borderTop: "1px solid var(--line)", padding: "10px 0" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{p.title}</b>
            <span className="muted small" style={{ display: "block" }}>{p.variants.length === 1 ? (p.variants[0].sku ? `SKU ${p.variants[0].sku}` : "No SKU") : `${p.variants.length} variants`}</span>
          </div>
          <button type="button" onClick={() => void ignore(p)}>Ignore</button>
        </div>
      ))}
      {shown.length > 5 && <p className="muted small" style={{ marginBottom: 0 }}>And {shown.length - 5} more in the review.</p>}
    </section>
  );
}

/** Workspace, Shopify card: allow order access, run the import, or check again. */
export function ShopifySales({ shop, allowed, imported }: { shop: string; allowed: boolean; imported: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useCallback(async () => {
    setBusy(true); setProblem(null); setMessage("Reading your sales…");
    try {
      const r = await readAllSales((n) => setMessage(`Reading your sales… ${n} lines so far`));
      if (r.error) { setMessage(null); setProblem(r.error); }
      else setMessage(`Done: ${r.added} new and ${r.updated} updated sale lines.`);
      router.refresh();
    } catch { setMessage(null); setProblem("The import was interrupted. Try again."); }
    finally { setBusy(false); }
  }, [router]);
  return (
    <div style={{ borderTop: "1px solid var(--line)", marginTop: 14, paddingTop: 14 }}>
      <h4 style={{ margin: "0 0 6px" }}>Sales import</h4>
      <ul className="muted small" style={{ marginTop: 0, paddingLeft: 18 }}>
        <li>Paid orders only. Gift card sales are left out.</li>
        <li>Revenue is the product price after discounts, without tax or shipping.</li>
        <li>Refunds and cancellations come off the month of the original sale.</li>
        <li>The first import covers up to 12 months, or 60 days if Shopify gives no more.</li>
        <li>No customer names, emails or addresses are read.</li>
      </ul>
      {problem && <div className="errs" role="alert">{problem}</div>}
      {message && <p className="small" role="status">{message}</p>}
      {allowed ? (
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="primary" disabled={busy} onClick={() => void run()}>{imported ? "Check for new sales" : "Import sales"}</button>
          {imported && <Link href="/finances?tab=sales">Match items in Finances</Link>}
        </div>
      ) : (
        <a className="btn primary" href={`/api/shopify/start?sales=1&shop=${encodeURIComponent(shop)}`}>Allow order access</a>
      )}
    </div>
  );
}
