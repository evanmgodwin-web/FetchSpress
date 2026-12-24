import type { ReactNode } from "react";
import { ClampName } from "@/components/ClampName";

/**
 * The side pane (decision 257): ONE layout for the preview of anything in a list: a product, an order, an inventory item, a supplier.
 * A page never draws its own preview; it describes it with a `PaneModel` and the pane draws it, docked beside the list on a wide screen
 * and inside the shared Sheet on a narrower one (PreviewHost does the opening, closing and switching). Pure and server-safe.
 *
 * The parts, top to bottom: a breadcrumb with a close button; a hero (picture, one status chip, a serif title, a small mono line, the
 * buttons); optional tags; the stat band (3 to 5 figures that matter for this kind of thing, red when they need action); then sections,
 * each with a serif heading and either a quiet read-only table or one plain line saying it is empty; then optional notes. A preview is read only
 * (decision 259): no cards, hover states or links inside it; the buttons in the hero are the only way out.
 */
export type PaneStat = { label: string; value: ReactNode; tone?: "bad" | "good" };
export type PaneSectionModel = {
  title: string;
  /** A small link or button at the right of the heading ("+ Add price"). */
  aside?: ReactNode;
  /** The section's content. Leave it out to show the dashed placeholder instead. */
  children?: ReactNode;
  /** What an empty section says (plain text; the place to add things is the full page). */
  empty?: { text: string };
};
export type PaneModel = {
  /** Breadcrumb after the list's own name, before the code ("NES", "Yageli Acrylic Co"). */
  crumbs?: string[];
  /** The last crumb, set in the mono face (a SKU or PO number). */
  code?: string;
  /** A picture or an Avatar. */
  image?: ReactNode;
  /** The one status chip above the title. */
  chip?: ReactNode;
  title: string;
  /** The small line under the title (SKU and barcode, supplier and date). */
  meta?: ReactNode;
  /** The buttons: first the main one (`btn primary`), then the rest. */
  actions: ReactNode;
  /** Category chips; drawn to the right of the small line under the title. */
  tags?: ReactNode;
  stats?: PaneStat[];
  sections?: PaneSectionModel[];
  notes?: string | null;
};

export function PaneStats({ stats }: { stats: PaneStat[] }) {
  return (
    <div className="sp-stats">
      {stats.map((s) => (
        <div key={s.label} className="sp-stat"><span className="sp-sl">{s.label}</span><b className={`sp-sv${s.tone ? ` ${s.tone}` : ""}`}>{s.value}</b></div>
      ))}
    </div>
  );
}

export function PaneSection({ title, aside, children, empty }: PaneSectionModel) {
  const filled = children !== undefined && children !== null && children !== false;
  return (
    <section className="sp-sec">
      <div className="sp-sh"><h4>{title}</h4>{aside && <span className="sp-aside">{aside}</span>}</div>
      {filled ? children : <div className="sp-none">{empty?.text ?? "Nothing here yet."}</div>}
    </section>
  );
}

/** Everything under the hero: tags, the stat band, the sections and the notes. Used by the docked pane and by the sheet. */
export function PaneBody({ model }: { model: PaneModel }) {
  return (
    <div className="sp-body">
      {model.stats && model.stats.length > 0 && <PaneStats stats={model.stats} />}
      {model.sections?.map((s) => <PaneSection key={s.title} {...s} />)}
      {model.notes && <section className="sp-sec"><div className="sp-sh"><h4>Notes</h4></div><div className="sp-notes">{model.notes}</div></section>}
    </div>
  );
}

/** The docked pane's hero: picture, chip, title, small line and buttons. */
export function PaneHero({ model }: { model: PaneModel }) {
  return (
    <div className="sp-hero">
      {model.image && <div className="sp-img">{model.image}</div>}
      <div className="sp-ht">
        {model.chip && <div>{model.chip}</div>}
        <ClampName name={model.title} tag="h2" />
        {(model.meta || model.tags) && <div className="sp-metarow">{model.meta && <span className="mono muted small">{model.meta}</span>}{model.tags && <span className="tags">{model.tags}</span>}</div>}
        <div className="sp-acts">{model.actions}</div>
      </div>
    </div>
  );
}

/** A name over a small muted line: the first cell of most table rows. */
export function PaneName({ name, sub, mono }: { name: ReactNode; sub?: ReactNode; mono?: boolean }) {
  return <div className="sp-nm"><div className={`sp-n1${mono ? " mono" : ""}`}>{name}</div>{sub && <div className="sp-n2">{sub}</div>}</div>;
}

export type PaneCol = { label: string; /** right-aligned figure column */ num?: boolean; /** a width for a column that is not the first ("64px"); the first takes the rest */ width?: string };
/**
 * A quiet read-only table for a section: small uppercase column titles, thin dividers, no borders around rows. The first column takes the
 * remaining width; `leading` is an optional picture or initial before it.
 */
export function PaneTable({ cols, rows, leading = false }: { cols: PaneCol[]; leading?: boolean; rows: { key: string; leading?: ReactNode; cells: ReactNode[] }[] }) {
  const tpl = [...(leading ? ["32px"] : []), ...cols.map((c, i) => (i === 0 ? "minmax(0,1fr)" : c.width ?? "auto"))].join(" ");
  return (
    <div className="sp-tbl" role="table">
      <div className="sp-th" role="row" style={{ gridTemplateColumns: tpl }}>
        {cols.map((c, i) => <span key={c.label} className={c.num ? "num" : undefined} role="columnheader" style={leading && i === 0 ? { gridColumn: "1 / span 2" } : undefined}>{c.label}</span>)}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="sp-tr" role="row" style={{ gridTemplateColumns: tpl }}>
          {leading && <span className="sp-lead">{r.leading}</span>}
          {r.cells.map((cell, i) => <div key={i} className={cols[i]?.num ? "num" : undefined} role="cell">{cell}</div>)}
        </div>
      ))}
    </div>
  );
}
