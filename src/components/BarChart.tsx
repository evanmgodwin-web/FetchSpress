import type { Bucket } from "@/lib/forecast";

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Plain SVG bars (no client script). Hover or long-press a bar for its orders; past-due bars are red. */
export function BarChart({ buckets, label, currency, plain }: { buckets: Bucket[]; label: string; currency: string; plain?: boolean }) {
  const W = 760, H = 260, L = 58, R = 10, T = 22, B = 30;
  const pw = W - L - R, ph = H - T - B;
  const top = niceMax(Math.max(plain ? 4 : 400, ...buckets.map((b) => b.value)) * 1.05);
  const axis = new Intl.NumberFormat("en-US", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 });
  const full = new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 });
  const fmt = (n: number): string => (plain ? Math.round(n).toLocaleString("en-US") : axis.format(n));
  const fmtFull = (n: number): string => (plain ? n.toLocaleString("en-US") : full.format(n));
  const bw = pw / buckets.length;
  const every = Math.ceil(buckets.length / 10);
  const y = (i: number) => T + ph * (1 - i / 4);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="barchart">
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(i)} y2={y(i)} className="ch-grid" />
          <text x={L - 8} y={y(i) + 4} textAnchor="end" className="ch-lbl">{fmt((top * i) / 4)}</text>
        </g>
      ))}
      {buckets.map((b, i) => {
        const h = (ph * b.value) / top;
        const x = L + i * bw;
        return (
          <g key={i}>
            {b.value > 0 && (
              <>
                <rect x={x + bw * 0.18} y={T + ph - h} width={bw * 0.64} height={h} rx={3} className={b.late ? "ch-bar late" : "ch-bar"}><title>{b.tip}</title></rect>
                {buckets.length <= 12 && <text x={x + bw / 2} y={T + ph - h - 6} textAnchor="middle" className="ch-val">{fmtFull(b.value)}</text>}
              </>
            )}
            {i % every === 0 && <text x={x + bw / 2} y={H - 10} textAnchor="middle" className="ch-lbl">{b.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}
