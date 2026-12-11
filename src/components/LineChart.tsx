export type LinePoint = { t: number; y: number; label: string; tip: string };

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Plain SVG line with one dot per order. */
export function LineChart({ points, s, e, label, currency }: { points: LinePoint[]; s: number; e: number; label: string; currency: string }) {
  const W = 760, H = 250, L = 62, R = 14, T = 22, B = 30;
  const pw = W - L - R, ph = H - T - B;
  const top = niceMax(Math.max(...points.map((p) => p.y)) * 1.15);
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2 });
  const X = (t: number) => L + (e > s ? (t - s) / (e - s) : 0.5) * pw;
  const Y = (v: number) => T + ph * (1 - v / top);
  const long = (e - s) / 864e5 > 120;
  const tick = (t: number) => { const d = new Date(t); return long ? `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const cx = (x: number) => Math.min(W - R - 22, Math.max(L + 22, x));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="barchart">
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={Y((top * i) / 4)} y2={Y((top * i) / 4)} className="ch-grid" />
          <text x={L - 8} y={Y((top * i) / 4) + 4} textAnchor="end" className="ch-lbl">{money.format((top * i) / 4)}</text>
        </g>
      ))}
      {[0, 1, 2, 3, 4].map((i) => { const t = s + ((e - s) * i) / 4; return <text key={i} x={X(t)} y={H - 10} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} className="ch-lbl">{tick(t)}</text>; })}
      {points.length > 1 && <polyline className="ch-line" points={points.map((p) => `${X(p.t)},${Y(p.y)}`).join(" ")} />}
      {points.map((p, i) => (
        <g key={i}>
          <circle className="ch-dot" cx={X(p.t)} cy={Y(p.y)} r={5}><title>{p.tip}</title></circle>
          {points.length <= 12 && <text x={cx(X(p.t))} y={Y(p.y) - 11} textAnchor="middle" className="ch-val">{p.label}</text>}
        </g>
      ))}
    </svg>
  );
}
