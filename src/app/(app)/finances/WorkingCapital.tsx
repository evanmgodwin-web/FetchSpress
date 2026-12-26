import type { SupabaseClient } from "@supabase/supabase-js";
import { Chip } from "@/components/Chip";
import { CapitalApproach } from "@/components/CapitalApproach";
import { CapitalRefresh } from "@/components/CapitalRefresh";
import { DataTable } from "@/components/DataTable";
import { InlineEdit } from "@/components/InlineEdit";
import { StatTile, StatTiles } from "@/components/StatTile";
import { money } from "@/lib/format";
import { summaryEnabled } from "@/lib/aiConfig";
import { APPROACHES, REASON_LABEL, asApproach, standing } from "@/lib/workingCapital";
import { ESTIMATE_COLUMNS, normalise, type StoredEstimate } from "@/lib/workingCapitalRun";

type Facts = { active_skus?: number; average_restock_cost_per_sku?: number; due_next_30_days?: number; supplier_cycle_days_order_to_delivery?: number; skus_with_order_history?: number;
  skus_cost_estimated_from_msrp_less_typical_margin?: number; typical_margin?: { percent: number; source: string; products_it_comes_from: number; of_which_from_what_was_paid_on_orders: number } };

/** The Working capital tab of Finances (decision 210): the target, the amount set aside against it, why, and how it has moved. */
export async function WorkingCapitalTab({ supabase, workspace }: { supabase: SupabaseClient; workspace: { id: string; currency: string; timezone: string } }) {
  const cur = workspace.currency;
  const fmt = (n: number) => money(n, cur);
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: workspace.timezone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const [histRes, setRes, prodRes] = await Promise.all([
    supabase.from("working_capital_estimates").select(`${ESTIMATE_COLUMNS}, inputs`).eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("working_capital_settings").select("saved_amount, approach").eq("workspace_id", workspace.id).maybeSingle(),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).is("archived_at", null),
  ]);
  const notReady = !!histRes.error;
  const rows = ((histRes.data ?? []) as unknown as (StoredEstimate & { inputs: Facts })[]).map((r) => ({ ...normalise(r), inputs: r.inputs }));
  const latest = rows[0] ?? null;
  const settings = setRes.data as { saved_amount: number | string | null; approach: string | null } | null;
  const saved = settings && settings.saved_amount !== null ? Number(settings.saved_amount) : null;
  const approach = asApproach(settings?.approach);
  const productCount = prodRes.count ?? 0;

  const disclaimer = (
    <p className="muted small" role="note" style={{ margin: "16px 0 0" }}>
      <b>Not financial advice.</b> This is an automatic estimate, not financial advice, and it is subject to change at any time. It is updated over time as your
      buying behavior is tracked: each time an order is created, changes status or has a payment recorded, it is worked out again.
    </p>
  );

  if (notReady) {
    return <section className="card"><div className="empty">The working capital estimate is not set up in this database yet.</div></section>;
  }
  if (!latest) {
    return (
      <section className="card">
        <div className="cardhead"><h3>Working capital</h3></div>
        {productCount === 0
          ? <div className="empty">Add products to the catalogue and the estimate will appear here.</div>
          : <><p className="muted">Working out your first estimate from your products, orders and what is due…</p><CapitalRefresh auto /></>}
        {disclaimer}
      </section>
    );
  }

  const f = latest.inputs ?? {};
  const st = standing(saved, latest.recommended, latest.per_new_sku);
  const gapText = st.state === "unset"
    ? "Enter what you have set aside to see whether you are ready to add products."
    : st.state === "ready"
      ? st.skusCovered > 0
        ? `You are at or above the target. Your savings could carry about ${st.skusCovered} more product${st.skusCovered === 1 ? "" : "s"} (each adds roughly ${fmt(latest.per_new_sku)} to the target).`
        : `You are at the target. Each extra product adds roughly ${fmt(latest.per_new_sku)}, so build a little more cushion before adding products.`
      : `${fmt(st.gap)} to go before it is a good time to add products.`;
  const tone = st.state === "ready" ? "good" : st.state === "unset" ? undefined : "warn";
  const fillPct = Math.max(0, Math.min(100, st.pct));

  return (
    <>
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead">
          <h3>Recommended working capital</h3>
          <span className="rowacts">
            <Chip tone={latest.source === "ai" ? "info" : undefined}>{latest.source === "ai" ? "AI-refined" : "Formula estimate"}</Chip>
            <CapitalRefresh />
          </span>
        </div>
        <CapitalApproach current={approach} />
        <div className="capnum">
          <b>{fmt(latest.recommended)}</b>
          <span className="muted">likely range {fmt(latest.low)} to {fmt(latest.high)}</span>
        </div>
        <p className="muted small" style={{ margin: "4px 0 0" }}>Cash to keep in the bank so restocking never needs debt. Updated {when(latest.created_at)} · {REASON_LABEL[latest.reason] ?? latest.reason}.</p>
        {latest.narrative.summary && <p style={{ margin: "12px 0 0" }}>{latest.narrative.summary}</p>}
        {latest.narrative.drivers.length > 0 && (
          <ul className="capdrivers">{latest.narrative.drivers.map((d, i) => <li key={i}>{d}</li>)}</ul>
        )}
        {latest.narrative.note && <p className="muted small">{latest.narrative.note}</p>}
        {disclaimer}
      </section>

      <StatTiles label="What the estimate is based on">
        <StatTile label="Active products" value={f.active_skus ?? latest.skus} sub={f.skus_with_order_history !== undefined ? `${f.skus_with_order_history} with order history` : undefined} />
        <StatTile label="Avg restock cost" value={fmt(f.average_restock_cost_per_sku ?? 0)} sub="filled in where there is no history" />
        <StatTile label="Due in 30 days" value={fmt(f.due_next_30_days ?? 0)} sub="already committed" />
        {f.typical_margin && (
          <StatTile label="Typical margin" value={`${Math.round(f.typical_margin.percent)}%`} sub={f.typical_margin.products_it_comes_from > 0
            ? `from ${f.typical_margin.products_it_comes_from} product${f.typical_margin.products_it_comes_from === 1 ? "" : "s"}; fills ${f.skus_cost_estimated_from_msrp_less_typical_margin ?? 0} missing cost${f.skus_cost_estimated_from_msrp_less_typical_margin === 1 ? "" : "s"}`
            : "default until products have an MSRP and a cost"} />
        )}
        <StatTile label="Supplier cycle" value={`${f.supplier_cycle_days_order_to_delivery ?? "—"} days`} sub="production start to delivered" />
        <StatTile label="Confidence" value={latest.narrative.confidence[0].toUpperCase() + latest.narrative.confidence.slice(1)} sub={latest.narrative.confidence === "high" ? "plenty of history" : "sharpens with more orders"} />
      </StatTiles>

      <section className="card" style={{ margin: "16px 0" }}>
        <div className="cardhead"><h3>Ready to add products?</h3></div>
        <dl className="kv ie-kv">
          <InlineEdit label="Set aside so far" action="finances.saveCapitalSaved" success="Amount saved" hidden={{}} field={<input name="saved" inputMode="decimal" defaultValue={saved === null ? "" : String(saved)} aria-label="Amount set aside in your working-capital account" placeholder="0.00" />}>
            {saved === null ? null : <b>{fmt(saved)}</b>}
          </InlineEdit>
        </dl>
        {st.state !== "unset" && (
          <>
            <div className="meterlabel"><span>{st.pct}% of the {fmt(latest.recommended)} target</span><span>{st.state === "ready" ? "At or above target" : `${fmt(st.gap)} short`}</span></div>
            <div className="meter"><i style={{ width: `${fillPct}%`, background: tone ? `var(--${tone})` : undefined }} /></div>
          </>
        )}
        <p style={{ margin: "4px 0 0" }}>{gapText}</p>
        {latest.narrative.expansion && <p className="muted small" style={{ margin: "8px 0 0" }}>{latest.narrative.expansion}</p>}
        <p className="muted small" style={{ margin: "8px 0 0" }}>Enter the balance of the account you keep for restocking. The more products you carry, the more cash it takes to restock them when they run low around the same time, so wait until the account is at or above the target before expanding.</p>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>How the estimate moved</h3><span className="muted small">Latest {rows.length}</span></div>
        <DataTable kind="inline">
          <thead><tr><th>When</th><th>Why</th><th className="num">Recommended</th><th>Range</th><th>Approach</th><th>Source</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{when(r.created_at)}</td><td>{REASON_LABEL[r.reason] ?? r.reason}</td><td className="num">{fmt(r.recommended)}</td>
                <td className="muted">{fmt(r.low)} to {fmt(r.high)}</td><td>{APPROACHES[asApproach(r.approach)].label}</td><td>{r.source === "ai" ? "AI-refined" : "Formula"}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        <details className="muted small" style={{ marginTop: 12 }}>
          <summary>How it is worked out</summary>
          <p>Each active product gets a typical restock cost: what its last orders cost, or an estimate from its supplier price times your typical order quantity. A product with no cost at all is estimated from its MSRP less your typical margin, never from the MSRP itself. Your typical margin is the middle margin across products that have an MSRP and a cost, using what you actually paid on recent orders where there is one and the supplier price otherwise; a 60% default is used only until some product has both. Gaps are filled with the typical product. A product is in the &quot;pipeline&quot; (cash paid, goods not yet landed) for roughly the supplier cycle divided by how often it is reordered. Products do not restock one at a time, so a 9-in-10 allowance for several landing together is added, plus what is already due in the next 30 days. The target is never less than one average order. {summaryEnabled() ? "An AI model then checks the number against your buying trend and can adjust it within a limited range." : "The AI refinement is switched off for this deployment, so the formula number is shown."} Figures are sent to Anthropic&apos;s Claude without names of people or emails.</p>
        <p>The approach sets how much of a busy stretch the cash should cover: Conservative about 19 in 20 plus a 10% cushion, Moderate about 9 in 10, Aggressive about 7 in 10. Changing it works the estimate out again, and the table above records each change.</p>
        </details>
      </section>
    </>
  );
}
