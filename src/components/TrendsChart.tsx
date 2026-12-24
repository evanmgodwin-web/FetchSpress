import Link from "next/link";
import type { ReactNode } from "react";
import { TREND_RANGES } from "@/lib/trends";

/** The body of a Purchase trends graph, the same on a product and a supplier (decision 277): periods, the freight choice, the chart and its notes. */
export function TrendsChart({ range, rangeHref, freight, chart, foot, empty, note }: {
  range: string; rangeHref: (range: string) => string;
  /** Left out when freight does not apply to what is charted. */
  freight?: { on: boolean; without: string; with: string };
  chart: ReactNode; foot: string; empty: string; note: string;
}) {
  return (
    <div className="chart">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div className="seg scrollx" role="group" aria-label="Period">
          {TREND_RANGES.map(([k, v]) => <Link key={k} href={rangeHref(k)} replace scroll={false} className={range === k ? "on" : undefined}>{v}</Link>)}
        </div>
        {freight && (
          <div className="seg" role="group" aria-label="Freight">
            <Link href={freight.without} replace scroll={false} className={!freight.on ? "on" : undefined}>Without freight</Link>
            <Link href={freight.with} replace scroll={false} className={freight.on ? "on" : undefined}>With freight</Link>
          </div>
        )}
      </div>
      {chart ? <>{chart}<div className="small muted" style={{ marginTop: 8 }}>{foot}</div></> : <div className="empty">{empty}</div>}
      <p className="muted small" style={{ marginBottom: 0 }}>{note}</p>
    </div>
  );
}
