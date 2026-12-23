import Link from "next/link";
import type { ReactNode } from "react";
import { SwipeSnooze } from "@/components/SwipeSnooze";

/**
 * The row card (decision 191; registered in docs/Design-System.md). One item in a list inside a card, drawn as a small card of its own: a name,
 * a status label and a muted line of detail at the left, and one figure or label at the right, centred on the row. Use it for any list of
 * things on a card (the orders behind a Home tile, products to reorder, orders finishing soon) instead of a bare `ul.plain`.
 * Server-safe: no state.
 *
 * - `lead` is the name ("PO-00004", a product name); `mono` sets it in the order-number face. `badge` is a Chip or StatusChip beside it.
 * - `meta` is the muted second line. Links inside it stay clickable.
 * - `figure` is the one thing at the right: an amount, a count of days, or a Chip. Leave it out and the row simply has no right side.
 * - `leading` is a picture at the far left (a product thumbnail or an Avatar), centred on the row.
 * - `action` is a primary button at the far right, after the figure (a Link with className "btn primary"). Every row of a list gives the same
 *   wording length so the buttons line up; they share one fixed width.
 * - `slot` is a small quiet control at the row's right edge that appears when the row is hovered or focused, while the figure and action slide gently left to make room (the snooze clock, decision 248). Nothing is reserved when it is hidden.
 * - `swipe` makes the row swipe left on touch screens to snooze that product (decision 248).
 * - `href` makes the whole card a link (the lead is the link, stretched over the card). Without it the card is plain.
 */
export function RowCardList({ children }: { children: ReactNode }) {
  return <ul className="rowcards">{children}</ul>;
}

export function RowCard({ lead, mono = false, badge, meta, figure, action, href, leading, slot, swipe }: { lead: ReactNode; mono?: boolean; badge?: ReactNode; meta?: ReactNode; figure?: ReactNode; action?: ReactNode; href?: string; leading?: ReactNode; slot?: ReactNode; swipe?: { productId: string; cartons: number; name: string } }) {
  const name = <span className={mono ? "mono rc-name" : "rc-name"}>{lead}</span>;
  const body = (
    <>
      {leading && <div className="rc-lead">{leading}</div>}
      <div className="rc-main">
        <div className="rc-top">{href ? <Link className="rc-link" href={href}>{name}</Link> : name}{badge}</div>
        {meta && <div className="rc-meta muted small">{meta}</div>}
      </div>
      {figure !== undefined && figure !== null && <div className="rc-figure">{figure}</div>}
      {action && <div className="rc-action">{action}</div>}
      {slot !== undefined && <div className="rc-snooze">{slot}</div>}
    </>
  );
  if (swipe) return <SwipeSnooze productId={swipe.productId} cartons={swipe.cartons} name={swipe.name}>{body}</SwipeSnooze>;
  return <li className={`rowcard${href ? " linked" : ""}`}>{body}</li>;
}
