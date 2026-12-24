import type { ReactNode } from "react";
import { ClampName } from "@/components/ClampName";

/**
 * The list beside a preview (decision 266): a small version of the page's table, the same on Catalogue, Inventory and Orders.
 * Column headings, then one row per item: picture, name with a detail line, and one figure with its status chip under it.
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

export function QvRow({ id, label, leading, name, mono = false, sub, figure, tone, chip, archived = false, attrs }: {
  id: string; label: string; leading: ReactNode; name: string; /** The name is a code such as a PO number. */ mono?: boolean; sub: ReactNode;
  figure: ReactNode; tone?: "bad" | "good"; chip?: ReactNode; archived?: boolean; attrs?: Record<string, unknown>;
}) {
  return (
    <div className={`qvitem${archived ? " archived" : ""}`} data-qv={id} tabIndex={0} aria-label={label} {...attrs}>
      {leading}
      <span className={`qvtext${mono ? " code" : ""}`}><ClampName name={name} /><span className="qvsub">{sub}</span></span>
      <span className="qvfig"><b className={tone}>{figure}</b>{chip}</span>
    </div>
  );
}
