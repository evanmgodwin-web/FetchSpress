"use client";

import { useId } from "react";
import { useWidth } from "@/lib/useWidth";
import { labelPriorities, placeLabels } from "@/lib/chartLabels";
import type { Bucket } from "@/lib/forecast";

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Plain SVG bars, drawn at the real width of their card (1 unit = 1 pixel) so text stays the same size as the rest of the page
 * on a wide screen; the number of x labels follows the room there is. Hover or long-press a bar for its orders; past-due bars are red.
 */
export function BarChart({ buckets, label, currency, plain }: { buckets: Bucket[]; label: string; currency: string; plain?: boolean }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const hatch = `hatch${useId().replace(/:/g, "")}`;
  const W = Math.max(280, width), H = 250, L = 58, R = 10, T = 22, B = 30;
  const pw = W - L - R, ph = H - T - B;
  const top = niceMax(Math.max(plain ? 4 : 400, ...buckets.map((b) => b.value)) * 1.05);
  const axis = new Intl.NumberFormat("en-US", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 });
  const full = new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 });
  const fmt = (n: number): string => (plain ? Math.round(n).toLocaleString("en-US") : axis.format(n));
  const fmtFull = (n: number): string => (plain ? n.toLocaleString("en-US") : full.format(n));
  const bw = pw / buckets.length;
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(pw / 64))));
  const y = (i: number) => T + ph * (1 - i / 4);
  // value labels: no two may overlap, and none may cover a taller neighbouring bar (decision 173)
  const bars = buckets.map((b, i) => ({ b, i, h: (ph * b.value) / top, x: L + i * bw })).filter((r) => r.b.value > 0);
  const pri = labelPriorities(bars.map((r) => r.b.value));
  const lab = placeLabels(
    bars.map((r, k) => ({ x: r.x + bw / 2, y: T + ph - r.h, text: fmtFull(r.b.value), priority: pri[k], lift: 6 })),
    { minX: L, maxX: W - R, minY: 6, obstacles: bars.map((r) => ({ l: r.x + bw * 0.18, r: r.x + bw * 0.82, t: T + ph - r.h, b: T + ph })) },
  );
  const drawn = bars.map((r, k) => ({ r, k })).sort((a, b) => Number(lab[b.k].show) - Number(lab[a.k].show));
  return (
    <div ref={box} className="chartbox">
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="barchart">
      <defs>
        {/* the Gantt chart's "projected" stripes */}
        <pattern id={hatch} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="4" height="8" className="ch-stripe" />
        </pattern>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(i)} y2={y(i)} className="ch-grid" />
          <text x={L - 8} y={y(i) + 4} textAnchor="end" className="ch-lbl">{fmt((top * i) / 4)}</text>
        </g>
      ))}
      {drawn.map(({ r, k }) => (
        <g key={r.i} className="ch-pt" tabIndex={0}>
          {(() => {
            const open = Math.min(r.h, (ph * (r.b.open ?? 0)) / top);
            const x = r.x + bw * 0.18, w = bw * 0.64, base = T + ph;
            const cls = r.b.late ? "ch-bar late" : "ch-bar";
            if (open <= 0) return <rect x={x} y={base - r.h} width={w} height={r.h} rx={3} className={cls} data-tip={r.b.tip} />;
            // One bar with one hover: the whole height is the striped shape, and the paid part is painted over its foot without catching the pointer.
            const paid = r.h - open, c = Math.min(3, paid);
            return (<>
              <rect x={x} y={base - r.h} width={w} height={r.h} rx={3} fill={`url(#${hatch})`} className="ch-open" data-tip={r.b.tip} />
              {paid > 0 && <path className="ch-paid" d={`M${x - 0.75} ${base - paid}h${w + 1.5}v${paid + 0.75 - c}q0 ${c} ${-c} ${c}h${-(w + 1.5 - 2 * c)}q${-c} 0 ${-c} ${-c}z`} />}
            </>);
          })()}
          <text x={lab[k].x} y={lab[k].y} textAnchor="middle" className={lab[k].show ? "ch-val" : "ch-val hid"}>{fmtFull(r.b.value)}</text>
        </g>
      ))}
      {buckets.map((b, i) => i % every === 0 && <text key={`x${i}`} x={L + i * bw + bw / 2} y={H - 10} textAnchor="middle" className="ch-lbl">{b.label}</text>)}
    </svg>
    </div>
  );
}
