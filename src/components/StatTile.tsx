import { Children, type CSSProperties, type ReactNode } from "react";

/**
 * A row of metric tiles that are not buttons (decision 204): small uppercase label, the figure large, one line of context
 * under it. Same look as the Home tiles (which are buttons that open cards). Use it to put the headline numbers of a
 * detail page at the top; keep to about three to six tiles. `tone` tints a tile that needs attention ("alert") like the
 * Home Reorder soon tile; `size="sm"` is for a figure that is text such as a date, so it still fits the tile.
 */
export function StatTiles({ label, children }: { label: string; children: ReactNode }) {
  // One column per tile on a computer, so a short row never wraps and leaves a tile alone on a second line.
  return <div className="statrow tilerow" role="group" aria-label={label} style={{ "--tiles": Children.count(children) } as CSSProperties}>{children}</div>;
}

export function StatTile({ label, value, sub, tone, size }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "alert"; size?: "sm" }) {
  return (
    <div className={`stat tilebtn tilestat${tone ? ` t-${tone}` : ""}${size === "sm" ? " tilesm" : ""}`}>
      <span>{label}</span><b>{value}</b>{sub != null && <small>{sub}</small>}
    </div>
  );
}
