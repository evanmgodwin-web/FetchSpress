import { useLayoutEffect, useState, type RefObject } from "react";
import { placeCard, type Box, type Placed } from "@/lib/hoverPosition";

/** Measures a hover card once it is on the page and works out where it goes. Returns null until measured (keep it invisible until then). */
export function useCardPlacement(active: boolean, anchor: Box | null, cardRef: RefObject<HTMLElement | null>, depends: unknown): Placed | null {
  const [placed, setPlaced] = useState<Placed | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!active || !anchor || !card) { setPlaced(null); return; }
    setPlaced(placeCard({ anchor, card: { width: card.offsetWidth, height: card.offsetHeight }, viewport: { width: window.innerWidth, height: window.innerHeight } }));
  }, [active, anchor?.left, anchor?.top, anchor?.width, anchor?.height, depends]); // eslint-disable-line react-hooks/exhaustive-deps
  return placed;
}
