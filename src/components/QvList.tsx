import type { ReactNode } from "react";
import { ClampName } from "@/components/ClampName";

/**
 * The list beside a preview (decision 266): a small version of the page's table, the same on Catalogue, Inventory and Orders.
 * Column headings, then one row per item: picture, name with a detail line, and one figure with its status chip under it.
 * It is a summary of the table row (decision 267): anything shown in both is set in the table's own type, color and format.
 * Shown only while a preview is open on a wide screen; `.qvlist` and `.qvitem` are what the preview host and its arrow keys look for.
 */
export function QvList({ label, head, linkNames = false, children }: { label: string; head: [string, string]; /** The table shows this page's names as green links. */ linkNames?: boolean; children: ReactNode }) {
  return (
    <div className="qvlist" aria-label={label} data-links={linkNames ? "" : undefined}>
      <div className="qvhead" aria-hidden="true"><span>{head[0]}</span><span>{head[1]}</span></div>
      {children}
    </div>
  );
}

export function QvRow({ id, label, leading, name, mono = false, aside, sub, figure, tone, chip, flag = false, archived = false, attrs }: {
  id: string; label: string; leading: ReactNode; name: string; /** The name is a code such as a PO number. */ mono?: boolean; /** Beside the name, such as an order's date. */ aside?: ReactNode; sub: ReactNode;
  figure: ReactNode; tone?: "good" | "stock"; chip?: ReactNode; /** Tinted like a flagged table row. */ flag?: boolean; archived?: boolean; attrs?: Record<string, unknown>;
}) {
  return (
    <div className={`qvitem${flag ? " flag" : ""}${archived ? " archived" : ""}`} data-qv={id} tabIndex={0} aria-label={label} {...attrs}>
      {leading}
      <span className={`qvtext${mono ? " code" : ""}`}>{aside ? <span className="qvline"><ClampName name={name} /><span className="qvaside">{aside}</span></span> : <ClampName name={name} />}<span className="qvsub">{sub}</span></span>
      <span className="qvfig"><b className={tone}>{figure}</b>{chip}</span>
    </div>
  );
}
