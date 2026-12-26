"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fmtDate } from "@/lib/format";
import { MONTHS, MONTHS_SHORT, WEEKDAYS_SHORT, addDays, addMonths, longDate, monthGrid, monthTitle, parseIso, toIso } from "@/lib/calendar";

type Props = {
  /** Field name the form submits (YYYY-MM-DD). Leave out when a screen keeps the value in its own state. */
  name?: string;
  /** Controlled value, YYYY-MM-DD or "". */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Today in the workspace's time zone, YYYY-MM-DD. */
  today: string;
  className?: string;
  /** Show a Clear button (for optional dates). */
  clearable?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  /** Earliest day that can be picked, YYYY-MM-DD. */
  min?: string;
  /** Latest day that can be picked, YYYY-MM-DD. */
  max?: string;
};

const W = 300;

/**
 * The one date picker for the whole app (decision 125), replacing the browser's own calendar so it looks like the rest of the app.
 * The field shows the date the way the app writes dates everywhere ("Dec 13, 2026"); the form still receives YYYY-MM-DD.
 * Keyboard: arrows move by day or week, Page Up/Down by month (Shift: year), Home/End to the week's ends, Enter picks, Esc closes.
 * Problems are shown by the form (ActionForm finds the field by its name; New order passes className="invalid").
 */
export function DatePicker({ name, value, defaultValue = "", onChange, today, className, clearable, placeholder = "Choose a date", ariaLabel, min, max }: Props) {
  const [inner, setInner] = useState(defaultValue);
  const cur = value ?? inner;
  const valid = parseIso(cur) ? cur : "";
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"days" | "months">("days");
  const [view, setView] = useState(valid || today); // any date inside the month being shown
  const [focus, setFocus] = useState(valid || today); // the day that has keyboard focus
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0, top: 0 });
  const trig = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const hid = useRef<HTMLInputElement>(null);
  const id = useId();

  const commit = useCallback((v: string) => {
    if (value === undefined) setInner(v);
    onChange?.(v);
    // lets a form's "edit clears the error" logic (and anything else listening) know the field changed
    trig.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [value, onChange]);

  // a form reset (after "Record a payment") puts the field back to its starting date
  useEffect(() => {
    const form = hid.current?.form ?? trig.current?.closest("form");
    if (!form || value !== undefined) return;
    const back = () => setInner(defaultValue);
    form.addEventListener("reset", back);
    return () => form.removeEventListener("reset", back);
  }, [defaultValue, value]);

  function place() {
    const r = trig.current!.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8));
    const below = window.innerHeight - r.bottom;
    setPos(below >= 372 || below >= r.top ? { left, top: r.bottom + 6 } : { left, bottom: window.innerHeight - r.top + 6 });
  }
  function show() {
    const start = valid || today;
    setView(start); setFocus(start); setMode("days"); place(); setOpen(true);
  }
  function close(back = true) { setOpen(false); if (back) trig.current?.focus(); }
  function pick(iso: string) { commit(iso); close(); }

  // close on a click elsewhere, on resize and when the page behind scrolls
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !trig.current?.contains(t)) close(false); };
    const away = (e: Event) => { if (!pop.current?.contains(e.target as Node)) close(false); };
    document.addEventListener("mousedown", down);
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away, true);
    return () => { document.removeEventListener("mousedown", down); window.removeEventListener("resize", away); window.removeEventListener("scroll", away, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // keep keyboard focus on the focused day
  useLayoutEffect(() => {
    if (!open || mode !== "days") return;
    pop.current?.querySelector<HTMLButtonElement>(`button[data-iso="${focus}"]`)?.focus({ preventScroll: true });
  }, [open, mode, focus, view]);

  function moveTo(iso: string) { setFocus(iso); const a = parseIso(iso)!, v = parseIso(view)!; if (a.y !== v.y || a.m !== v.m) setView(iso); }

  function gridKey(e: React.KeyboardEvent) {
    const k = e.key;
    const step: Record<string, string> = {
      ArrowLeft: addDays(focus, -1), ArrowRight: addDays(focus, 1), ArrowUp: addDays(focus, -7), ArrowDown: addDays(focus, 7),
      PageUp: addMonths(focus, e.shiftKey ? -12 : -1), PageDown: addMonths(focus, e.shiftKey ? 12 : 1),
      Home: addDays(focus, -new Date(Date.UTC(parseIso(focus)!.y, parseIso(focus)!.m - 1, parseIso(focus)!.d)).getUTCDay()),
      End: addDays(focus, 6 - new Date(Date.UTC(parseIso(focus)!.y, parseIso(focus)!.m - 1, parseIso(focus)!.d)).getUTCDay()),
    };
    if (step[k]) { e.preventDefault(); moveTo(step[k]); }
  }
  function popKey(e: React.KeyboardEvent) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }

  const off = (iso: string) => (!!min && iso < min) || (!!max && iso > max);
  const v = parseIso(view)!;
  const cells = monthGrid(v.y, v.m);
  const shiftMonth = (n: number) => { const next = addMonths(view, n); setView(next); setFocus(next); };

  return (
    <>
      {name && <input ref={hid} type="hidden" name={name} value={valid} />}
      <button
        ref={trig} type="button" className={`datefield${className ? " " + className : ""}`} data-field={name}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={ariaLabel ? `${ariaLabel}: ${valid ? fmtDate(valid) : "no date"}` : undefined}
        onClick={() => (open ? close(false) : show())}
      >
        <span className={valid ? undefined : "ph"}>{valid ? fmtDate(valid) : placeholder}</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
      </button>
      {open && createPortal(
        <div ref={pop} id={id} className="dpop" role="dialog" aria-label="Choose a date" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: W }} onKeyDown={popKey}>
          <div className="dhead">
            {mode === "days" ? (
              <>
                <button type="button" className="dnav" aria-label="Previous month" onClick={() => shiftMonth(-1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg></button>
                <button type="button" className="dtitle" aria-live="polite" onClick={() => setMode("months")}>{monthTitle(v.y, v.m)}</button>
                <button type="button" className="dnav" aria-label="Next month" onClick={() => shiftMonth(1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button>
              </>
            ) : (
              <>
                <button type="button" className="dnav" aria-label="Previous year" onClick={() => setView(addMonths(view, -12))}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg></button>
                <span className="dtitle static" aria-live="polite">{v.y}</span>
                <button type="button" className="dnav" aria-label="Next year" onClick={() => setView(addMonths(view, 12))}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button>
              </>
            )}
          </div>
          {mode === "days" ? (
            <div role="grid" aria-label={monthTitle(v.y, v.m)} onKeyDown={gridKey}>
              <div className="dweek" role="row">{WEEKDAYS_SHORT.map((d, i) => <span key={i} role="columnheader">{d}</span>)}</div>
              <div className="dgrid">
                {cells.map((c) => (
                  <button
                    key={c.iso} type="button" role="gridcell" data-iso={c.iso} tabIndex={c.iso === focus ? 0 : -1} aria-selected={c.iso === valid} aria-label={longDate(c.iso)}
                    aria-current={c.iso === today ? "date" : undefined}
                    className={`dday${c.inMonth ? "" : " out"}${c.iso === today ? " today" : ""}${c.iso === valid ? " sel" : ""}`}
                    aria-disabled={off(c.iso) || undefined}
                    onClick={() => { if (!off(c.iso)) pick(c.iso); }}
                  >{c.day}</button>
                ))}
              </div>
            </div>
          ) : (
            <div className="dmonths">
              {MONTHS_SHORT.map((m, i) => (
                <button key={m} type="button" aria-label={`${MONTHS[i]} ${v.y}`} className={`dmon${v.m === i + 1 ? " sel" : ""}`} onClick={() => { const next = toIso(v.y, i + 1, 1); setView(next); setFocus(next); setMode("days"); }}>{m}</button>
              ))}
            </div>
          )}
          <div className="dfoot">
            {!off(today) && <button type="button" className="dlink" onClick={() => pick(today)}>Today</button>}
            {clearable && valid && <button type="button" className="dlink muted" onClick={() => { commit(""); close(); }}>Clear</button>}
          </div>
        </div>,
        trig.current?.closest("dialog") ?? document.body,
      )}
    </>
  );
}
