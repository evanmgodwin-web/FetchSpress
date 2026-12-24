"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listOrderRefs, type OrderRef } from "@/components/noteActions";
import { fmtDate } from "@/lib/format";
import { pickerQuery } from "@/lib/noteRefs";

const WIDTH = 300, HEIGHT = 260;

/** Where the character at `index` sits inside the textarea, measured with a hidden copy of its text. */
function caretBox(area: HTMLTextAreaElement, index: number) {
  const style = window.getComputedStyle(area);
  const copy = document.createElement("div");
  for (const p of ["box-sizing", "width", "padding", "border-width", "border-style", "font", "letter-spacing", "line-height", "text-transform"]) copy.style.setProperty(p, style.getPropertyValue(p));
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", top: "0", left: "0" });
  copy.textContent = area.value.slice(0, index);
  const mark = document.createElement("span");
  mark.textContent = "\\";
  copy.appendChild(mark);
  document.body.appendChild(copy);
  const box = { left: mark.offsetLeft, top: mark.offsetTop - area.scrollTop, height: mark.offsetHeight };
  copy.remove();
  return box;
}

/**
 * The note field every record page shares (decision 289): the text, an Important flag, and an order picker that opens at the
 * cursor when "\" is typed. Choosing an order writes its number into the sentence.
 */
export function NotesEditor({ defaultValue, important, canFlag, selfId }: { defaultValue: string; important: boolean; canFlag: boolean; selfId?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [caret, setCaret] = useState(0);
  const [at, setAt] = useState(0);
  const [orders, setOrders] = useState<OrderRef[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const area = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | null>(null);

  const query = anchor === null ? null : pickerQuery(value, anchor, caret);
  const words = (query ?? "").toLowerCase().split(" ").filter(Boolean);
  const found = (orders ?? []).filter((o) => o.id !== selfId && words.every((w) => `${o.number} ${o.supplier} ${o.status} ${o.date} ${fmtDate(o.date)}`.toLowerCase().includes(w))).slice(0, 8);
  // A space after words that match nothing means the person has carried on writing.
  const open = query !== null && !(orders && found.length === 0 && query.endsWith(" "));
  const active = Math.min(at, Math.max(0, found.length - 1));

  const place = useCallback(() => {
    const el = area.current;
    if (!el || anchor === null) return;
    const r = el.getBoundingClientRect(), c = caretBox(el, anchor);
    const below = r.top + c.top + c.height + 4;
    setPos({
      left: Math.max(8, Math.min(r.left + c.left, window.innerWidth - WIDTH - 8)),
      top: below + HEIGHT > window.innerHeight ? Math.max(8, r.top + c.top - HEIGHT - 4) : below,
    });
  }, [anchor]);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [open, place]);
  useLayoutEffect(() => {
    if (nextCaret.current === null || !area.current) return;
    area.current.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  const change = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value, c = e.target.selectionStart;
    setValue(text);
    setCaret(c);
    setAt(0);
    if (text.length > value.length && text[c - 1] === "\\") {
      setAnchor(c - 1);
      if (!orders) { setFailed(false); listOrderRefs().then(setOrders).catch(() => setFailed(true)); }
    } else if (anchor !== null && pickerQuery(text, anchor, c) === null) setAnchor(null);
  };

  const choose = (o: OrderRef) => {
    if (anchor === null) return;
    const after = value.slice(caret);
    const insert = after.startsWith(" ") ? o.number : `${o.number} `;
    nextCaret.current = anchor + insert.length;
    setValue(value.slice(0, anchor) + insert + after);
    setCaret(anchor + insert.length);
    setAnchor(null);
    area.current?.focus();
  };

  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAnchor(null); return; }
    if (!found.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(found[active]); }
  };

  return (
    <>
      <textarea ref={area} name="notes" rows={5} maxLength={5000} value={value} aria-label="Notes"
        onChange={change} onKeyDown={keys} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onBlur={() => setAnchor(null)} />
      <div className="notetools">
        {canFlag && <><input type="hidden" name="flag_form" value="1" /><label className="noteflag"><input type="checkbox" name="notes_important" defaultChecked={important} />Important</label></>}
        <span className="muted small">Type \ to link an order</span>
      </div>
      {open && createPortal(
        <div className="notepick" style={{ left: pos.left, top: pos.top, width: WIDTH, maxHeight: HEIGHT }} role="listbox" aria-label="Orders" onMouseDown={(e) => e.preventDefault()}>
          {failed ? <p className="muted small">Orders could not be loaded.</p>
            : !orders ? <p className="muted small">Loading orders…</p>
              : found.length === 0 ? <p className="muted small">No order matches.</p>
                : found.map((o, i) => (
                  <button key={o.id} type="button" role="option" aria-selected={i === active} tabIndex={-1} onMouseEnter={() => setAt(i)} onClick={() => choose(o)}>
                    <b>{o.number}</b><span>{o.supplier}</span><small>{o.status} · {fmtDate(o.date)}</small>
                  </button>
                ))}
        </div>, document.body)}
    </>
  );
}
