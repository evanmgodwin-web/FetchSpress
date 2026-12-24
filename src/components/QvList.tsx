import Link from "next/link";
import type { ReactNode } from "react";
import { ClampName } from "@/components/ClampName";
import { SwipeSnooze } from "@/components/SwipeSnooze";

/**
 * The app's list row (decisions 266 and 270): picture, name with a detail line, one figure and its status chip, under column headings.
 * Two places use it, with one type for the title, the line beneath it and every figure (decision 268):
 *
 * - **Beside a preview** (Catalogue, Inventory, Orders): the summary row, and what the preview host and its arrow keys look for (`.qvlist`, `.qvitem`).
 * - **In a Home card** (`fit`): the list follows its own width. Wide, it is the full row, with the extra `cols` and a Status column, like the page
 *   tables. Narrow, it is the summary row. A row may carry one action button at the end, in both.
 */
export type RowCol = { head: string; w: number };
export type RowCell = { v: ReactNode; /** A number, set like the figure. */ num?: boolean; /** Low stock or overdue: shown in red. */ red?: boolean };

export function QvList({ label, head, fit, children }: {
  label: string; head: [string, string];
  /** A list in a card: the extra columns of the full row, and the room each row keeps for a button. */
  fit?: { cols?: RowCol[]; action?: boolean; /** No status column. */ plain?: boolean; /** The action is an overflow menu. */ menus?: boolean };
  children: ReactNode;
}) {
  return (
    <div className={`qvlist${fit ? " fit" : ""}${fit?.plain ? " plain" : ""}${fit?.menus ? " menus" : ""}`} aria-label={label}>
      <div className="qvhead" aria-hidden="true">
        <span className="qvhname">{head[0]}</span>
        {fit?.cols?.map((c) => <span key={c.head} className="qvcol" style={{ width: c.w }}>{c.head}</span>)}
        <span className="qvhfig">{head[1]}</span>
        {fit && !fit.plain && <span className="qvhstat">Status</span>}
        {fit?.action && <span className="qvact" />}
      </div>
      {children}
    </div>
  );
}

export function QvRow({ id, label, leading, name, aside, sub, fullSub, cols, cells, figure, chip, flag = false, low = false, archived = false, attrs, fit = false, href, action, slot, swipe }: {
  id: string; label: string; leading: ReactNode; name: string; /** Beside the name, such as an order's date. */ aside?: ReactNode; sub: ReactNode;
  figure: ReactNode; chip?: ReactNode; /** Tinted like a flagged table row. */ flag?: boolean; /** The figure is stock at or under the safety level, or a date that has passed: shown in red. */ low?: boolean; archived?: boolean; attrs?: Record<string, unknown>;
  /** A row in a card (`QvList fit`): it opens no preview. */
  fit?: boolean;
  /** The line beneath the name in the full row, where the summary's line has moved into a column. */
  fullSub?: ReactNode; cols?: RowCol[]; cells?: RowCell[];
  /** Makes the name a link; in a card the whole row follows it. */
  href?: string; action?: ReactNode; /** A small control that shows on hover, such as the snooze clock. */ slot?: ReactNode;
  swipe?: { productId: string; cartons: number; name: string };
}) {
  const title = href ? <Link className="qvlink" href={href}><ClampName name={name} /></Link> : <ClampName name={name} />;
  const body = (
    <>
      {leading}
      <span className="qvtext">
        {aside ? <span className="qvline">{title}<span className="qvaside">{aside}</span></span> : title}
        {fullSub === undefined ? <span className="qvsub">{sub}</span> : <><span className="qvsub qvshort">{sub}</span><span className="qvsub qvlong">{fullSub}</span></>}
      </span>
      {cols?.map((c, i) => <span key={c.head} className={`qvcol${cells?.[i]?.num ? " num" : ""}${cells?.[i]?.red ? " lowstock" : ""}`} style={{ width: c.w }}>{cells?.[i]?.v}</span>)}
      <span className="qvfig"><b className={low ? "lowstock" : undefined}>{figure}</b>{fit ? <span className="qvchip">{chip}</span> : chip}</span>
      {action !== undefined && <span className="qvact">{action}</span>}
      {slot !== undefined && <span className="qvslot">{slot}</span>}
    </>
  );
  const cls = `qvitem${flag ? " flag" : ""}${archived ? " archived" : ""}${href && fit ? " linked" : ""}`;
  if (swipe) return <SwipeSnooze className={cls} productId={swipe.productId} cartons={swipe.cartons} name={swipe.name}>{body}</SwipeSnooze>;
  return <div className={cls} {...(fit ? {} : { "data-qv": id, tabIndex: 0, "aria-label": label })} {...attrs}>{body}</div>;
}
