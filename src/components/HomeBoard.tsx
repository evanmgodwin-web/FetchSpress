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
 * - On a wide screen a pinned card can be made half width (the button beside its pin); two half-width cards that follow each other sit side by side and are the same height. The Daily summary and To-do cards cannot (decision 232). Remembered per browser under `fs:home-half`.
 * - Pins are remembered per browser under `fs:home-pins`. Until a person has pinned or unpinned anything, "Coming up" and "Reorder soon"
 *   are pinned, which is what Home showed before the tiles opened cards.
 */
export type BoardTile = { id: string; label: string; value: ReactNode; sub: string; tone: string; panel: string };
export type BoardCard = { id: string; label: string; node: ReactNode };

const PINS_KEY = "fs:home-pins";
const HALF_KEY = "fs:home-half";
export const DEFAULT_PINS = ["home-finishing", "home-due30", "home-reorder"];

const BoardCtx = createContext<{ pins: string[]; half: string[]; open: string | null; togglePin: (id: string) => void; toggleHalf: (id: string) => void; close: (id: string) => void } | null>(null);

const PinIcon = ({ filled }: { filled: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 3h6l-1 5 3 3v1.5H5V11l3-3-1-5z" /><path d="M10 12.5V17" />
  </svg>
);

/** The pin (and, for a card that is only open for the moment, the close button) in a panel's title row. */
export function PanelActions({ id }: { id: string }) {
  const ctx = useContext(BoardCtx);
  if (!ctx) return null;
  const pinned = ctx.pins.includes(id);
  const isHalf = ctx.half.includes(id);
  const transient = ctx.open === id && !pinned;
  return (
    <span className="cc-actions">
      <button type="button" className="ico pinbtn" aria-pressed={pinned} aria-label={pinned ? "Unpin this card from Home" : "Pin this card to Home"}
        data-tip={pinned ? "Unpin\nremoves it from Home" : "Pin to Home"} onClick={() => ctx.togglePin(id)}>
        <PinIcon filled={pinned} />
      </button>
      {pinned && (
        <button type="button" className="ico halfbtn" aria-pressed={isHalf} aria-label={isHalf ? "Make this card full width" : "Make this card half width, beside the next half-width card"}
          data-tip={isHalf ? "Full width" : "Half width\nsits beside the next half-width card"} onClick={() => ctx.toggleHalf(id)}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">{isHalf ? <rect x="3" y="4" width="14" height="12" rx="2" /> : <><rect x="3" y="4" width="6.2" height="12" rx="1.6" /><rect x="10.8" y="4" width="6.2" height="12" rx="1.6" /></>}</svg>
        </button>
      )}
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
  const [half, setHalf] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(HALF_KEY) ?? "null"); if (Array.isArray(v)) setHalf(v.map(String)); } catch { /* none remembered */ }
    try { const v = JSON.parse(localStorage.getItem(PINS_KEY) ?? "null"); if (Array.isArray(v)) setPins(v.map(String).flatMap((id) => (id === "home-coming-up" ? ["home-finishing", "home-due30"] : [id]))); /* "Coming up" became two cards */ } catch { /* no saved pins: the defaults stay */ }
  }, []);
  const known = new Set(panels.map((p) => p.id));
  const save = (next: string[]) => { setPins(next); try { localStorage.setItem(PINS_KEY, JSON.stringify(next)); } catch { /* the pins just are not remembered */ } };

  function toggleHalf(id: string) {
    const next = half.includes(id) ? half.filter((h) => h !== id) : [...half, id];
    setHalf(next); try { localStorage.setItem(HALF_KEY, JSON.stringify(next)); } catch { /* the choice just is not remembered */ }
  }
  function togglePin(id: string) {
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
    <BoardCtx.Provider value={{ pins, half, open, togglePin, toggleHalf, close: (id) => setOpen((o) => (o === id ? null : o)) }}>
      <div className="statrow" role="group" aria-label="Order summary">
        {tiles.map((t) => {
          const isPinned = pins.includes(t.panel);
          const isFixed = fixedIds.includes(t.panel); // a card with no pin: always on Home, the tile just goes to it
          const selected = open === t.panel && !isPinned;
          return (
            <button key={t.id} type="button" className={`stat statbtn tilebtn t-${t.tone}${selected ? " selected" : ""}`} aria-pressed={selected}
              aria-label={`${t.label}: ${typeof t.value === "string" || typeof t.value === "number" ? t.value : ""}. ${isPinned || isFixed ? "Go to its card" : "Show its card"}`}
              onClick={() => pick(t.panel)}>
              <span>{t.label}</span><b>{t.value}</b><small>{t.sub}</small>
              {isPinned && <svg className="tilepin" width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6l-1 5 3 3v1.5H5V11l3-3-1-5z" fill="currentColor" /></svg>}
            </button>
          );
        })}
      </div>
      <ReorderStack storageKey="fs:home-cards" half={half.filter((id) => pins.includes(id) && known.has(id))} cards={[
        // The card that is only open for the moment sits in the stack under one fixed slot, so it can be dragged like the others, and picking another tile swaps it in place.
        ...(transient ? [{ id: "home-peek", label: transient.label, node: <Fragment key={transient.id}>{transient.node}</Fragment> }] : []),
        ...pinnedCards, ...fixed,
      ]} />
    </BoardCtx.Provider>
  );
}
