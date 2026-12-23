"use client";

import { Fragment, createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ReorderStack } from "@/components/Reorder";

/**
 * The Home board (decision 190): the summary tiles across the top, and the cards that sit below them.
 *
 * - A tile is a button. Clicking it opens that tile's card just under the row of tiles. Clicking another tile swaps the card; clicking the
 *   same tile, or the card's close button, puts it away. A card that is not pinned is only ever there for the moment; it takes one slot in the
 *   stack (so it has a drag handle too) and the next tile picked replaces it in that slot.
 * - A card's pin keeps it on Home. Pinned cards live in the rearrangeable stack (drag handle, fold and unfold), in the order the person chose.
 *   Unpinning a card takes it off Home; its tile brings it back.
 * - Cards with no tile (the Daily summary, To-do) are always on Home and are rearranged with the pinned ones.
 * - Pins are remembered per browser under `fs:home-pins`. Until a person has pinned or unpinned anything, "Coming up" and "Reorder soon"
 *   are pinned, which is what Home showed before the tiles opened cards.
 */
export type BoardTile = { id: string; label: string; value: ReactNode; sub: string; tone: string; panel: string };
export type BoardCard = { id: string; label: string; node: ReactNode };

const PINS_KEY = "fs:home-pins";
const MONEY = ["owed", "due30"]; // shown in the green band at the bottom of the metrics card

const ICONS: Record<string, ReactNode> = {
  open: <><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="2" /><path d="M9 12h.01M13 12h2M9 16h.01M13 16h2" /></>,
  reorder: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></>,
  finishing: <path d="M6 3h12M6 21h12M7 3v3.5a5 5 0 0 0 2 4L12 12l-3 1.5a5 5 0 0 0-2 4V21M17 3v3.5a5 5 0 0 1-2 4L12 12l3 1.5a5 5 0 0 1 2 4V21" />,
  arriving: <><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /><path d="M5 17H3V6a1 1 0 0 1 1-1h9v12M9 17h6M13 8h4l3 3v6h-1" /></>,
  freight: <path d="M2 20c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M4 17l-1-5 9-3 9 3-1 5M12 9V4h3" />,
  cycle: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  owed: <path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6" />,
  due30: <><rect x="4" y="5" width="16" height="16" rx="2" /><path d="M16 3v4M8 3v4M4 11h16M12 14v5M14 15h-3a1 1 0 0 0 0 2h2a1 1 0 0 1 0 2h-3" /></>,
};
/** The small line icon beside a metric's label (decision 250). */
const TileIcon = ({ id }: { id: string }) => (
  <svg className="hm-ico" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICONS[id] ?? ICONS.open}</svg>
);
export const DEFAULT_PINS = ["home-finishing", "home-due30", "home-reorder"];

const BoardCtx = createContext<{ pins: string[]; open: string | null; togglePin: (id: string) => void; close: (id: string) => void } | null>(null);

const PinIcon = ({ filled }: { filled: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 3h6l-1 5 3 3v1.5H5V11l3-3-1-5z" /><path d="M10 12.5V17" />
  </svg>
);

/** Whether a Home card starts folded when its person has not chosen yet (decision 246): a pinned card does, so Home reads as a short list of one-line rows; a card that is only open for the moment, and the cards that are always on Home, start open. */
export function useStartsClosed(id: string): boolean {
  const ctx = useContext(BoardCtx);
  return !!ctx && ctx.pins.includes(id) && ctx.open !== id;
}

/** The pin (and, for a card that is only open for the moment, the close button) in a panel's title row. */
export function PanelActions({ id }: { id: string }) {
  const ctx = useContext(BoardCtx);
  if (!ctx) return null;
  const pinned = ctx.pins.includes(id);
  const transient = ctx.open === id && !pinned;
  return (
    <span className="cc-actions">
      <button type="button" className="ico pinbtn" aria-pressed={pinned} aria-label={pinned ? "Unpin this card from Home" : "Pin this card to Home"}
        data-tip={pinned ? "Unpin\nremoves it from Home" : "Pin to Home"} onClick={() => ctx.togglePin(id)}>
        <PinIcon filled={pinned} />
      </button>
      {transient && (
        <button type="button" className="ico" aria-label="Close this card" data-tip="Close" onClick={() => ctx.close(id)}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      )}
    </span>
  );
}

export function HomeBoard({ tiles, panels, fixed }: { tiles: BoardTile[]; panels: BoardCard[]; fixed: BoardCard[] }) {
  const [pins, setPins] = useState<string[]>(DEFAULT_PINS);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(PINS_KEY) ?? "null"); if (Array.isArray(v)) setPins(v.map(String).flatMap((id) => (id === "home-coming-up" ? ["home-finishing", "home-due30"] : [id]))); /* "Coming up" became two cards */ } catch { /* no saved pins: the defaults stay */ }
  }, []);
  const known = new Set(panels.map((p) => p.id));
  const save = (next: string[]) => { setPins(next); try { localStorage.setItem(PINS_KEY, JSON.stringify(next)); } catch { /* the pins just are not remembered */ } };

  function togglePin(id: string) {
    if (!pins.includes(id)) { try { localStorage.setItem(`fs:card:${id}`, "open"); } catch { /* it just starts folded next time */ } } // a card you just pinned stays open until you fold it
    save(pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id]); // unpinning takes the card off Home; pinning moves it into the stack
    setOpen((o) => (o === id ? null : o));
  }
  const fixedIds = fixed.map((f) => f.id);
  function pick(panel: string) {
    if (pins.includes(panel) || fixedIds.includes(panel)) { // already on Home: put away the card that was only open for the moment, and take the person to this one
      setOpen(null);
      document.getElementById(`${panel}-body`)?.closest("section")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setOpen((o) => (o === panel ? null : panel));
  }

  const byId = new Map(panels.map((p) => [p.id, p]));
  const pinnedCards = panels.filter((p) => pins.includes(p.id) && known.has(p.id));
  const transient = open && !pins.includes(open) ? byId.get(open) : undefined;

  return (
    <BoardCtx.Provider value={{ pins, open, togglePin, close: (id) => setOpen((o) => (o === id ? null : o)) }}>
      <div className="hmetrics" role="group" aria-label="Order summary">
        {[tiles.filter((t) => !MONEY.includes(t.id)), tiles.filter((t) => MONEY.includes(t.id))].map((group, gi) => group.length > 0 && (
          <div key={gi} className={gi === 0 ? "hm-top" : "hm-money"}>
            {group.map((t) => {
              const isPinned = pins.includes(t.panel);
              const isFixed = fixedIds.includes(t.panel); // a card with no pin: always on Home, the tile just goes to it
              const selected = open === t.panel && !isPinned;
              return (
                <button key={t.id} type="button" className={`hm-cell t-${t.tone}${selected ? " selected" : ""}`} aria-pressed={selected} data-tip={t.sub}
                  aria-label={`${t.label}: ${typeof t.value === "string" || typeof t.value === "number" ? t.value : ""}. ${t.sub}. ${isPinned || isFixed ? "Go to its card" : "Show its card"}`}
                  onClick={() => pick(t.panel)}>
                  <span className="hm-head"><TileIcon id={t.id} /><span className="hm-label">{t.label}</span>
                    {isPinned && <svg className="hm-pin" width="13" height="13" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6l-1 5 3 3v1.5H5V11l3-3-1-5z" fill="currentColor" /></svg>}
                    {t.tone === "alert" && !isPinned && <i className="hm-dot" aria-hidden="true" />}
                  </span>
                  <b>{t.value}</b>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <ReorderStack storageKey="fs:home-cards" pairable={[...pinnedCards.map((p) => p.id), ...(transient ? ["home-peek"] : [])]} peek={transient ? { slot: "home-peek", id: transient.id, pin: () => { save(pins.includes(transient.id) ? pins : [...pins, transient.id]); setOpen(null); } } : undefined} cards={[
        // The card that is only open for the moment sits in the stack under one fixed slot, so it can be dragged like the others, and picking another tile swaps it in place.
        ...(transient ? [{ id: "home-peek", label: transient.label, node: <Fragment key={transient.id}>{transient.node}</Fragment> }] : []),
        ...pinnedCards, ...fixed,
      ]} />
    </BoardCtx.Provider>
  );
}
