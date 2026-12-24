import type { ReactNode } from "react";

/**
 * The side pane (decision 257): ONE layout for the preview of anything in a list: a product, an order, an inventory item, a supplier.
 * A page never draws its own preview; it describes it with a `PaneModel` and the pane draws it, docked beside the list on a wide screen
 * and inside the shared Sheet on a narrower one (PreviewHost does the opening, closing and switching). Pure and server-safe.
 *
 * The parts, top to bottom: a breadcrumb with a close button; a hero (picture, one status chip, a serif title, a small mono line, the
 * buttons); optional tags; the stat band (3 to 5 figures that matter for this kind of thing, red when they need action); then sections,
 * each with a serif heading and either its content or a dashed placeholder with the action that fills it; then optional notes.
 */
export type PaneStat = { label: string; value: ReactNode; tone?: "bad" | "good" };
export type PaneSectionModel = {
  title: string;
  /** A small link or button at the right of the heading ("+ Add price"). */
  aside?: ReactNode;
  /** The section's content. Leave it out to show the dashed placeholder instead. */
  children?: ReactNode;
  /** The placeholder's words and, optionally, the button that fills the section. */
  empty?: { text: string; action?: ReactNode };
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
      {filled ? children : <div className="sp-empty"><span>{empty?.text ?? "Nothing here yet."}</span>{empty?.action}</div>}
    </section>
  );
}

/** Everything under the hero: tags, the stat band, the sections and the notes. Used by the docked pane and by the sheet. */
export function PaneBody({ model }: { model: PaneModel }) {
  return (
    <div className="sp-body">
      {model.tags && <div className="tags">{model.tags}</div>}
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
        <h2>{model.title}</h2>
        {model.meta && <span className="mono muted small">{model.meta}</span>}
        <div className="sp-acts">{model.actions}</div>
      </div>
    </div>
  );
}
