"use client";

import { Sheet } from "@/components/Sheet";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PaneBody, PaneHero, type PaneModel } from "@/components/SidePane";

const IGNORE = "a, button, input, select, textarea, label, summary, [data-qv-ignore]";

/**
 * The host of every side pane (decision 257). Any element on the page marked data-qv="<id>" opens the preview when clicked (or when Enter
 * or Space is pressed on it); links and buttons inside it keep doing their own thing. On a wide screen the list slides over into a narrow
 * scrolling column and the pane docks at the right; on a narrower screen it is the shared Sheet. `load` fetches one item's data and
 * `build` turns it into a PaneModel; the page decides what to show, the pane decides how it looks.
 */
export type PaneLoad<T> = (id: string) => Promise<{ ok: true; data: T } | { ok: false; error: string }>;
const WIDE = "(min-width:1100px)";
export function PreviewHost<T>({ root, noun, load, build, version }: { root: string; noun: string; load: PaneLoad<T>; build: (data: T, id: string) => PaneModel; /** Changes when the data on the page changes: what is open is read again, and nothing older is shown. */ version?: string }) {
  const [id, setId] = useState<string | null>(null);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, T>());
  const opener = useRef<HTMLElement | null>(null);
  const seq = useRef(0);
  const [wide, setWide] = useState(false);
  const idRef = useRef<string | null>(null);
  const wideRef = useRef(false);
  // Closing on a wide screen slides the panel out first (decision 160); the product stays "open" until that finishes.
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const leaveTimer = useRef<number | undefined>(undefined);
  idRef.current = id; wideRef.current = wide; leavingRef.current = leaving;
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const sync = () => setWide(mq.matches);
    sync(); mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const open = useCallback((productId: string, from: HTMLElement | null) => {
    opener.current = from;
    window.clearTimeout(leaveTimer.current); setLeaving(false); // opening again while it is sliding out brings it back
    setError(null);
    setData(cache.current.get(productId) ?? null); // show what we already know while the latest loads
    setId(productId);
    const mine = ++seq.current;
    load(productId).then((res) => {
      if (mine !== seq.current) return; // a newer product was opened since
      if (res.ok) { cache.current.set(productId, res.data); setData(res.data); } else setError(res.error);
    }).catch(() => { if (mine === seq.current) setError("This could not be loaded. Check your connection and try again."); });
  }, [load]);

  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    cache.current.clear();
    const cur = idRef.current;
    if (!cur) return;
    const mine = ++seq.current;
    load(cur).then((res) => { if (mine === seq.current && res.ok) { cache.current.set(cur, res.data); setData(res.data); } }).catch(() => { /* what is on screen stays */ });
  }, [version, load]);

  const finish = useCallback(() => {
    seq.current++;
    setLeaving(false); setId(null); setData(null); setError(null);
    opener.current?.focus();
  }, []);
  const close = useCallback(() => {
    if (!idRef.current || leavingRef.current) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!wideRef.current || calm) { finish(); return; }
    setLeaving(true);
    leaveTimer.current = window.setTimeout(finish, 220);
  }, [finish]);

  useEffect(() => {
    const target = (e: Event): HTMLElement | null => {
      const t = e.target as HTMLElement | null;
      const host = t?.closest<HTMLElement>("[data-qv]") ?? null;
      if (!host || !host.dataset.qv) return null;
      const inner = t?.closest(IGNORE);
      return inner && host.contains(inner) && inner !== host ? null : host;
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const host = target(e);
      if (host) open(host.dataset.qv as string, host);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && e.target instanceof HTMLElement && e.target.dataset.qv) {
        e.preventDefault();
        open(e.target.dataset.qv, e.target);
        return;
      }
      if (!idRef.current || !wideRef.current || leavingRef.current || document.querySelector("dialog[open], .cutbox")) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select") || t.isContentEditable)) return;
      if (e.key === "Escape") { close(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        // Up and down move through the products in the narrow list while the details are showing.
        const items = Array.from(document.querySelectorAll<HTMLElement>(".qvlist [data-qv]")).filter((el) => !el.hasAttribute("data-hide"));
        const at = items.findIndex((el) => el.dataset.qv === idRef.current);
        const next = items[at + (e.key === "ArrowDown" ? 1 : -1)];
        if (next && at >= 0) { e.preventDefault(); open(next.dataset.qv as string, next); next.scrollIntoView({ block: "nearest" }); }
      }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onClick); document.removeEventListener("keydown", onKey); };
  }, [open, close]);

  // On a wide screen the page switches to the split layout while a product is open (the list narrows, this panel docks at the right).
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".listpage");
    const split = wide && !!id;
    root?.classList.toggle("qvsplit", split);
    document.querySelectorAll<HTMLElement>("[data-qv]").forEach((el) => { if (split && el.dataset.qv === id) el.setAttribute("data-qv-on", ""); else el.removeAttribute("data-qv-on"); });
    return () => { root?.classList.remove("qvsplit"); };
  }, [id, wide]);

  if (!id) return null;
  const model = data ? build(data, id) : null;
  const body = (
    <>
      {error && <p className="alert" role="alert">{error} <button type="button" className="linkbtn" onClick={() => open(id, opener.current)}>Try again</button></p>}
      {!data && !error && <p className="muted" role="status">Loading…</p>}
      {model && <PaneBody model={model} />}
    </>
  );

  if (wide) {
    return (
      <aside className="qvpanel" data-leaving={leaving ? "" : undefined} aria-label={`Preview of ${model?.title ?? noun}`}>
        <div className="qvcrumb">
          <nav aria-label="Breadcrumb">
            <button type="button" className="linkbtn" onClick={close}>{root}</button>
            {model?.crumbs?.map((c) => <span key={c} style={{ display: "contents" }}><span aria-hidden="true">›</span><span>{c}</span></span>)}
            {model?.code && <><span aria-hidden="true">›</span><b className="mono">{model.code}</b></>}
          </nav>
          <button type="button" className="qvclose" aria-label="Close preview" onClick={close}>✕</button>
        </div>
        <div className="qvswap" key={id}>
          {model && <PaneHero model={model} />}
          {body}
        </div>
      </aside>
    );
  }

  return (
    <Sheet open onClose={close} side="right" heading={model?.title ?? noun} subtitle={model?.meta}
      footer={<>{model?.actions}<button type="button" onClick={close}>Close</button></>}>
      {model && (model.image || model.chip) && <div className="sp-body" style={{ marginBottom: 16 }}>{model.image && <div className="qvimg sp-sheetimg">{model.image}</div>}{model.chip && <div>{model.chip}</div>}</div>}
      {body}
    </Sheet>
  );
}
