import type { ReactNode } from "react";
import { ClampName } from "@/components/ClampName";

/**
 * The list beside a preview (decision 266): a small version of the page's table, the same on Catalogue, Inventory and Orders.
 * Column headings, then one row per item: picture, name with a detail line, and one figure with its status chip under it.
 * It is a summary of the table row, and both use one type for the title, the line beneath it and the figure (decision 268).
 * Shown only while a preview is open on a wide screen; `.qvlist` and `.qvitem` are what the preview host and its arrow keys look for.
 */
export function QvList({ label, head, children }: { label: string; head: [string, string]; children: ReactNode }) {
  return (
    <div className="qvlist" aria-label={label}>
      <div className="qvhead" aria-hidden="true"><span>{head[0]}</span><span>{head[1]}</span></div>
      {children}
    </div>
  );
}

export function QvRow({ id, label, leading, name, aside, sub, figure, chip, flag = false, low = false, archived = false, attrs }: {
  id: string; label: string; leading: ReactNode; name: string; /** Beside the name, such as an order's date. */ aside?: ReactNode; sub: ReactNode;
  figure: ReactNode; chip?: ReactNode; /** Tinted like a flagged table row. */ flag?: boolean; /** The figure is stock at or under the safety level: shown in red. */ low?: boolean; archived?: boolean; attrs?: Record<string, unknown>;
}) {
  return (
    <div className={`qvitem${flag ? " flag" : ""}${archived ? " archived" : ""}`} data-qv={id} tabIndex={0} aria-label={label} {...attrs}>
      {leading}
      <span className="qvtext">{aside ? <span className="qvline"><ClampName name={name} /><span className="qvaside">{aside}</span></span> : <ClampName name={name} />}<span className="qvsub">{sub}</span></span>
      <span className="qvfig"><b className={low ? "lowstock" : undefined}>{figure}</b>{chip}</span>
    </div>
  );
}
