# Hover states

Every piece of hover text in FetchSpress is drawn by one shared hover card, so it looks the same everywhere, works with the keyboard and on a phone, and stays on screen. **Rule: never use the browser's `title` attribute (or an SVG `<title>`) for hover text.** The automatic checks fail if a screen does.

| Need | Use | Notes |
|---|---|---|
| A short line of text on hover | `data-tip="…"` on the element | Drawn by `HoverLayer` (mounted once in the root layout). Shows on mouse hover and keyboard focus; a tap focuses it on a phone. Give non-interactive elements `tabIndex={0}` so the keyboard can reach the tip. Use `\n` for a line break. |
| Rich content (a list, several lines) | `<HoverCard label="…" content={…}>trigger</HoverCard>` | `src/components/HoverCard.tsx`. The trigger is a real button: hover or focus opens it, the pointer can move into the card, a tap toggles it, Escape or a click elsewhere closes it. |
| The little "i" help icon | `<span className="tip" tabIndex={0} data-tip="…">i</span>` | Same card. |

Placement (above, flipped below when there is no room, kept on screen, arrow pointing at the trigger) is one function, `placeCard` in `src/lib/hoverPosition.ts`, with tests.

## Where it is used now

| Place | How |
|---|---|
| Catalogue, Supplier column and card (+ N lists every supplier) | `HoverCard` |
| Margin "i" help on a supplier price | `data-tip` |
| Product name, New order and Details links on Catalogue | `data-tip` |
| Orders: Track (no URL yet), paid percentage bar, Est. completion header and its green, amber and red dots | `data-tip` |
| Inventory list: pencil beside the cartons on hand number (Correct the count, or Enter opening stock when none is recorded) | `data-tip` |
| Order page Production card: pencil beside a value (Edit order date, Edit production days, Edit supplier invoice number) | `data-tip` |
| Order page lines: trash can (Remove / Remove row) | `data-tip` |
| Order page Projected revenue card: the net revenue figure (shows revenue − product cost − shipping) | `data-tip` |
| Suppliers: Total spend label on the card | `data-tip` |
| Drag grip on a sortable item (Home cards, Open and On hold tasks): "Drag to reorder / or press the up and down arrow keys" | `data-tip` |
| Side navigation (collapsed): each icon shows its section name; the expand button | `data-tip` |
| Receipt phone page: Retry badge | `data-tip` |
| Categories page: drag grip | `data-tip` |
| Trend charts: dots and bars | `data-tip` |
| Orders list: document paperclip (count, or none) | `data-tip` |
