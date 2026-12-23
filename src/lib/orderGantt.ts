/**
 * The Orders Gantt chart (decision 215): one bar per order on a shared time line. Pure geometry, no database.
 * Each bar is the order's cycle: solid for the time it has really taken, hatched for what is projected to remain (from the
 * supplier's typical cycle, decision 214), red where it has run past that, with a marker at the supplier's own estimate.
 */
import { MON_NAMES, daysBetween, isoAdd } from "@/lib/forecast";
import type { Pace } from "@/lib/orderBoard";

export type GanttIn = {
  id: string; status: string; start: string; deliveredOn: string | null; pace: Pace;
};
export type GanttRow = GanttIn & {
  /** All positions are percentages (0 to 100) along the time line. */
  startPos: number;
  /** End of the solid part: delivery, or today for an open order. */
  realEndPos: number;
  /** Where the typical total lands (start + typical cycle); null when unknown. */
  typicalPos: number | null;
  /** The supplier's own estimated end; null when none was entered. */
  plannedPos: number | null;
  /** The hatched part (today to the projected end), as [from, to]; null when there is none. */
  remaining: [number, number] | null;
  /** The red part (past the typical end up to today), as [from, to]; null when on track or finished. */
  over: [number, number] | null;
};
export type Tick = { pos: number; label: string; major: boolean };
export type GanttScale = { min: string; max: string; days: number; todayPos: number; ticks: Tick[] };

const pad = (n: number) => String(n).padStart(2, "0");

/** The visible span: from a few days before the earliest start to a few days after the latest projected end (at least five weeks wide). */
export function ganttScale(rows: GanttIn[], today: string): { min: string; max: string } {
  let lo = today; let hi = today;
  for (const r of rows) {
    const ends = [r.start, r.deliveredOn, r.pace.projectedEnd, r.pace.plannedEnd].filter((x): x is string => !!x);
    for (const e of ends) { if (e < lo) lo = e; if (e > hi) hi = e; }
  }
  let min = isoAdd(lo, -3); let max = isoAdd(hi, 4);
  if (daysBetween(min, max) < 35) max = isoAdd(min, 35);
  return { min, max };
}

export function ganttRows(rows: GanttIn[], today: string): { rows: GanttRow[]; scale: GanttScale } {
  const { min, max } = ganttScale(rows, today);
  const days = Math.max(1, daysBetween(min, max));
  const pos = (iso: string) => Math.max(0, Math.min(100, (daysBetween(min, iso) / days) * 100));
  const out: GanttRow[] = rows.map((r) => {
    const open = r.status !== "delivered" && r.status !== "canceled";
    const real = r.deliveredOn ?? (open ? today : r.start);
    const typicalPos = r.pace.projectedEnd ? pos(r.pace.projectedEnd) : r.deliveredOn && r.pace.expected !== null ? pos(isoAdd(r.start, r.pace.expected)) : null;
    const startPos = pos(r.start);
    const realEndPos = pos(real);
    let remaining: GanttRow["remaining"] = null; let over: GanttRow["over"] = null;
    if (open && r.pace.state !== "not_started" && typicalPos !== null) {
      if (typicalPos > realEndPos) remaining = [realEndPos, typicalPos];
      else if (r.pace.state === "over") over = [typicalPos, realEndPos];
    }
    const plannedPos = r.pace.plannedEnd ? pos(r.pace.plannedEnd) : null;
    // With nothing to compare against, the supplier's own estimate still shows the time that is left.
    if (open && !remaining && !over && r.pace.state === "no_basis" && plannedPos !== null && plannedPos > realEndPos) remaining = [realEndPos, plannedPos];
    return { ...r, startPos, realEndPos, typicalPos, plannedPos, remaining, over };
  });
  // Axis: a tick every week for a short span, every two weeks for a medium one, every month for a long one.
  const ticks: Tick[] = [];
  if (days <= 70) {
    for (let k = 0; k <= days; k += 7) { const d = isoAdd(min, k); ticks.push({ pos: (k / days) * 100, label: `${MON_NAMES[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`, major: true }); }
  } else if (days <= 150) {
    for (let k = 0; k <= days; k += 14) { const d = isoAdd(min, k); ticks.push({ pos: (k / days) * 100, label: `${MON_NAMES[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`, major: true }); }
  } else {
    let y = +min.slice(0, 4); let m = +min.slice(5, 7);
    for (let n = 0; n < 40; n++) {
      m++; if (m > 12) { m = 1; y++; }
      const d = `${y}-${pad(m)}-01`;
      if (d > max) break;
      ticks.push({ pos: (daysBetween(min, d) / days) * 100, label: `${MON_NAMES[m - 1]}${m === 1 ? ` ${y}` : ""}`, major: true });
    }
  }
  return { rows: out, scale: { min, max, days, todayPos: pos(today), ticks } };
}

/** Rows in the order they read best: open work first (the longest-running at the top), then the latest delivered. */
export function sortGantt<T extends { status: string; start: string; deliveredOn: string | null }>(list: T[]): T[] {
  const rank = (s: string) => (s === "in_production" ? 0 : s === "shipped" ? 1 : s === "pending" ? 2 : 3);
  return [...list].sort((a, b) => rank(a.status) - rank(b.status) || (a.status === "delivered" ? (b.deliveredOn ?? "").localeCompare(a.deliveredOn ?? "") : a.start.localeCompare(b.start)));
}

