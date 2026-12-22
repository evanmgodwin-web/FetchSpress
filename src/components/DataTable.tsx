import type { ReactNode } from "react";

/**
 * The one table layout. Every table in the app renders through this, so side padding,
 * header height and row height are identical everywhere. All geometry lives in the
 * `.dtable` block at the end of globals.css (tokens: --dt-x, --dt-cell-x, --dt-head-y,
 * --dt-row-y); never set cell padding anywhere else.
 *
 * kind="list"   a list page's main table that can flip to cards (Catalogue, Inventory, Orders)
 * kind="page"   a list page's main table with no card view (Finances, Received)
 * kind="inline" a table inside a detail card
 *
 * selectable   rows can be ticked (see TableSelection.tsx for the behaviour): put `<SelectAll>` in the first column title via
 *              `SortTh lead=` with className `selhead`, and `<RowSelect>` inside `<span className="thumbsel">` next to the row's picture.
 * `className` adds classes to the <table> (qvtable, invtable, stackable, ...);
 * `wrapClassName` adds classes to the box around it.
 */
export function DataTable({ kind = "inline", id, selectable = false, className, wrapClassName, children }: {
  kind?: "list" | "page" | "inline";
  id?: string;
  selectable?: boolean;
  className?: string;
  wrapClassName?: string;
  children: ReactNode;
}) {
  const wrap = kind === "list" ? "otablewrap dtwrap" : kind === "page" ? "tablewrap dtwrap" : "tw dtwrap dtinline";
  const table = kind === "list" ? "otable dtable" : "dtable";
  return (
    <div id={id} className={[wrap, wrapClassName].filter(Boolean).join(" ")}>
      <table className={[table, selectable ? "dtsel" : "", className].filter(Boolean).join(" ")}>{children}</table>
    </div>
  );
}
