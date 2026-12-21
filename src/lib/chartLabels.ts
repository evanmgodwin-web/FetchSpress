/**
 * Shared label placement for every chart (decision 173). Value labels that would sit on top of each other are never drawn on top
 * of each other: the more important label keeps its place, the other moves to the free side of its mark if there is one, and
 * otherwise stays hidden until the person hovers (or taps) its mark. Every mark keeps its hover card either way.
 * Pure geometry in pixels, so the charts and the tests use the same code.
 */
export type Box = { l: number; r: number; t: number; b: number };
export type LabelIn = {
  x: number; y: number; text: string;
  /** Higher wins a contested spot. Default 1. */
  priority?: number;
  /** Distance from the mark up to the label's baseline. Default 11. */
  lift?: number;
  /** Allow the label to go below the mark when above is taken (line dots yes, bars no). */
  below?: boolean;
};
export type LabelOut = { x: number; y: number; show: boolean };
export type PlaceOptions = {
  minX: number; maxX: number; minY?: number; maxY?: number;
  /** Space the marks themselves take (dots, bars) so a label never covers a neighbouring mark. */
  obstacles?: Box[];
  charW?: number; height?: number;
};

const hit = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

export function placeLabels(items: LabelIn[], o: PlaceOptions): LabelOut[] {
  const charW = o.charW ?? 6.6, h = o.height ?? 13, pad = 3;
  const out: LabelOut[] = items.map((it) => ({ x: it.x, y: it.y - (it.lift ?? 11), show: false }));
  const order = items.map((_, i) => i).sort((a, b) => (items[b].priority ?? 1) - (items[a].priority ?? 1) || a - b);
  const taken: Box[] = [...(o.obstacles ?? [])];
  for (const i of order) {
    const it = items[i];
    const w = it.text.length * charW + pad * 2;
    const cx = Math.min(o.maxX - w / 2, Math.max(o.minX + w / 2, it.x));
    const above = it.y - (it.lift ?? 11);
    const spots = it.below ? [above, it.y + 20] : [above];
    out[i] = { x: cx, y: above, show: false };
    for (const base of spots) {
      const box: Box = { l: cx - w / 2, r: cx + w / 2, t: base - h, b: base + 3 };
      if (box.t < (o.minY ?? -Infinity) || box.b > (o.maxY ?? Infinity)) continue;
      if (taken.some((k) => hit(k, box))) continue;
      taken.push(box);
      out[i] = { x: cx, y: base, show: true };
      break;
    }
  }
  return out;
}

/** The priority to give each value: the newest and the highest and lowest are the ones worth keeping when there is no room for all. */
export function labelPriorities(values: number[]): number[] {
  if (values.length === 0) return [];
  const max = Math.max(...values), min = Math.min(...values);
  return values.map((v, i) => (i === values.length - 1 ? 3 : v === max || v === min ? 2 : 1));
}
