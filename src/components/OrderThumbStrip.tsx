"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Sheet } from "@/components/Sheet";
import { useCardPlacement } from "@/lib/useCardPlacement";
import type { Box } from "@/lib/hoverPosition";
import { THUMBS_SHOWN, PEEK_MAX, type OrderThumb, type OrderThumbs } from "@/lib/orderThumbTypes";

const LONG_PRESS_MS = 450;

function Pic({ it }: { it: OrderThumb }) {
  /* eslint-disable-next-line @next/next/no-img-element */
  return it.url ? <img className="thumb" src={it.url} alt="" loading="lazy" decoding="async" /> : <span className="thumb thumbav"><Avatar name={it.name} /></span>;
}

/** Every product on the order, picture and name (the hover card and the phone sheet show the same list). */
function ProductList({ thumbs }: { thumbs: OrderThumbs }) {
  const rest = thumbs.total - thumbs.items.length;
  return (
    <>
      <ul className="pplist">
        {thumbs.items.map((it, i) => <li key={i}><Pic it={it} /><span className="ppname">{it.name}</span></li>)}
      </ul>
      {rest > 0 && <p className="muted small ppmore">and {rest} more. Open the order to see them all.</p>}
    </>
  );
}

/**
 * The products of an order, on its card or in its table row (`compact`) (decisions 161, 196, 197): the first few as small pictures, "+N" for the rest, and how many different
 * products there are (not pieces). Hover it with a mouse to see every product's picture and name; press and hold it on a phone to see the
 * same list in a bottom sheet. The press does not open the order. The card around it is a link, so the hover card and the sheet are drawn
 * on the page itself and their clicks are kept from reaching the link.
 */
export function OrderThumbStrip({ thumbs, orderNumber, href, compact = false }: { thumbs: OrderThumbs | undefined; orderNumber: string; href: string; compact?: boolean }) {
  const [hover, setHover] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const press = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const held = useRef(false);
  const placed = useCardPlacement(hover, box, cardRef, hover);

  useEffect(() => () => { clearTimeout(timer.current); if (press.current) clearTimeout(press.current.t); }, []);
  useEffect(() => {
    if (!hover) return;
    const away = () => setHover(false);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setHover(false); };
    window.addEventListener("scroll", away, true); window.addEventListener("resize", away); document.addEventListener("keydown", key);
    return () => { window.removeEventListener("scroll", away, true); window.removeEventListener("resize", away); document.removeEventListener("keydown", key); };
  }, [hover]);

  if (!thumbs || thumbs.items.length === 0) return null;
  const shown = compact ? 3 : THUMBS_SHOWN; // the table column is narrower than a card
  const more = thumbs.total - shown;
  const names = thumbs.items.map((i) => i.name).join(", ");
  const count = `${thumbs.total} product${thumbs.total === 1 ? "" : "s"}`;

  const openSoon = () => { clearTimeout(timer.current); timer.current = setTimeout(() => { const r = row.current?.getBoundingClientRect(); if (r) setBox({ left: r.left, top: r.top, width: r.width, height: r.height }); setHover(true); }, 250); };
  const closeSoon = (ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => setHover(false), ms); };
  const cancelPress = () => { if (press.current) { clearTimeout(press.current.t); press.current = null; } };

  return (
    <div ref={row} className={`oproducts${compact ? " compact" : ""}`}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") openSoon(); }}
      onPointerLeave={(e) => { if (e.pointerType !== "touch") closeSoon(160); }}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") return;
        held.current = false; cancelPress();
        press.current = { x: e.clientX, y: e.clientY, t: setTimeout(() => { held.current = true; press.current = null; try { navigator.vibrate?.(8); } catch { /* no haptics */ } setSheet(true); }, LONG_PRESS_MS) };
      }}
      onPointerMove={(e) => { const p = press.current; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelPress(); }}
      onPointerUp={cancelPress} onPointerCancel={cancelPress}
      onContextMenu={(e) => { if (held.current || press.current) e.preventDefault(); }}
      onClickCapture={(e) => { if (held.current) { e.preventDefault(); e.stopPropagation(); held.current = false; } }}>
      <div className="othumbs" role="img" aria-label={`${count}: ${names}${thumbs.total > thumbs.items.length ? ` and ${thumbs.total - thumbs.items.length} more` : ""}`}>
        {thumbs.items.slice(0, shown).map((it, i) => <Pic key={i} it={it} />)}
        {more > 0 && <span className="thumbmore">+{more}</span>}
      </div>
      {!compact && <span className="ocount">{count}</span>}
      {typeof document !== "undefined" && createPortal(
        <div style={{ display: "contents" }} onClick={(e) => e.stopPropagation()}>
          {hover && (
            <div ref={cardRef} role="tooltip" aria-label={`Products on ${orderNumber}`} className={`hcard hrich ppcard${placed ? ` ${placed.side} in` : ""}`}
              style={{ left: placed?.left ?? 0, top: placed?.top ?? 0, visibility: placed ? "visible" : "hidden", ["--arrow" as string]: `${placed?.arrow ?? 20}px` }}
              onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={() => closeSoon(160)}>
              <div className="pphead">{orderNumber} · {count}</div>
              <ProductList thumbs={thumbs} />
            </div>
          )}
          <Sheet open={sheet} onClose={() => setSheet(false)} heading={orderNumber} subtitle={count} className="ppsheet"
            footer={<Link href={href} className="btn primary" onClick={() => setSheet(false)}>Open order</Link>}>
            <ProductList thumbs={thumbs} />
          </Sheet>
        </div>,
        document.body,
      )}
    </div>
  );
}
