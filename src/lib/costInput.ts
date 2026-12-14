/**
 * Unit costs are typed with at most 2 decimals (decision 135). This keeps only what can be part of such a number as it is typed
 * or pasted: digits and one decimal point, up to 9 digits before the point and `places` after it. A third decimal is simply not
 * accepted, so the box never holds a value that would fail validation afterwards.
 */
export function limitDecimals(raw: string, places = 2): string {
  const kept = raw.replace(/[^\d.]/g, "");
  const dot = kept.indexOf(".");
  if (dot === -1) return kept.slice(0, 9);
  const whole = kept.slice(0, dot).slice(0, 9);
  const frac = kept.slice(dot + 1).replace(/\./g, "").slice(0, places);
  return `${whole}.${frac}`;
}

/** A saved cost shown for editing: at least 2 decimals, and the extra ones only when an older cost really has them (8.4 → 8.40, 8.4125 stays). */
export function fmtCost(n: number): string {
  return n.toFixed(4).replace(/0{1,2}$/, "");
}
