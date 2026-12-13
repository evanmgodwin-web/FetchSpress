export type Box = { left: number; top: number; width: number; height: number };
export type Placed = { left: number; top: number; side: "top" | "bottom"; arrow: number };

/**
 * Where a hover card goes (decision 98): centred above what it points at, flipped below when there is no room above, kept
 * inside the screen with a margin, and with its little arrow still pointing at the centre of the thing it describes.
 * Positions are for a card with position: fixed.
 */
export function placeCard(a: { anchor: Box; card: { width: number; height: number }; viewport: { width: number; height: number }; gap?: number; margin?: number }): Placed {
  const gap = a.gap ?? 8;
  const margin = a.margin ?? 8;
  const { anchor, card, viewport } = a;
  const roomAbove = anchor.top - margin;
  const roomBelow = viewport.height - (anchor.top + anchor.height) - margin;
  const side: "top" | "bottom" = card.height + gap <= roomAbove || roomAbove >= roomBelow ? "top" : "bottom";
  const top = side === "top" ? anchor.top - gap - card.height : anchor.top + anchor.height + gap;
  const maxLeft = Math.max(margin, viewport.width - card.width - margin);
  const left = Math.min(Math.max(anchor.left + anchor.width / 2 - card.width / 2, margin), maxLeft);
  const arrow = Math.min(Math.max(anchor.left + anchor.width / 2 - left, 14), Math.max(14, card.width - 14));
  return { left, top: Math.max(margin, top), side, arrow };
}

/** Suppliers shown in the Catalogue's Supplier column: the first one, and how many more there are. */
export function supplierSummary(names: readonly string[]): { first: string | null; more: number } {
  return { first: names[0] ?? null, more: Math.max(0, names.length - 1) };
}
