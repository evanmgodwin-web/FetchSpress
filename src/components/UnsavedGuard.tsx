"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Warns before someone walks away from a screen with changes that are not saved (decision 118). Render it with `dirty` set while
 * there is something unsaved. It catches the three ways out: a link inside the app and the browser's Back button (both show the
 * "Leave without saving?" dialog), and closing or refreshing the tab (the browser's own warning, whose text cannot be changed).
 * Next.js has no built-in way to stop a page change, so links are caught on click, and Back is caught by keeping one extra history
 * entry while the screen is dirty. Nothing here runs while the screen is clean.
 */
let goAfterSave: ((path: string) => void) | null = null;

/**
 * Opens another screen once a save has worked. Use this instead of router.push on a screen that has an UnsavedGuard: it steps off the
 * guard's extra history entry first, so the save is not treated as walking away and the Back button is not left pointing at a stale form.
 */
export function navigateAfterSave(router: { push: (path: string) => void }, path: string) {
  if (goAfterSave) goAfterSave(path); else router.push(path);
}

export function UnsavedGuard({ dirty }: { dirty: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<string | null>(null); // a path, or "back"
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const guarded = useRef(false); // an extra history entry is in place
  const ignorePop = useRef(false); // the next Back/forward event was caused by us
  const pending = useRef<string | null>(null); // where to go once we are off the extra entry
  const leaving = useRef(false);

  // Closing or refreshing the tab.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // The extra history entry exists only while something is unsaved.
  useEffect(() => {
    if (dirty && !guarded.current) { window.history.pushState(window.history.state, "", window.location.href); guarded.current = true; }
    if (!dirty && guarded.current && !leaving.current) { guarded.current = false; ignorePop.current = true; window.history.back(); }
  }, [dirty]);
  useEffect(() => () => { if (guarded.current && !leaving.current) { guarded.current = false; window.history.back(); } }, []);

  useEffect(() => {
    // Links inside the app.
    const click = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const u = new URL(a.href, window.location.href);
      if (u.origin !== window.location.origin) return;
      if (u.pathname === window.location.pathname && u.search === window.location.search) return;
      e.preventDefault(); e.stopPropagation();
      setTarget(u.pathname + u.search + u.hash);
    };
    // The browser's Back button: put the page back and ask.
    const pop = () => {
      if (ignorePop.current) {
        ignorePop.current = false;
        const t = pending.current; pending.current = null;
        if (t) router.push(t);
        return;
      }
      if (!dirtyRef.current) return;
      window.history.pushState(window.history.state, "", window.location.href);
      setTarget("back");
    };
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", pop);
    return () => { document.removeEventListener("click", click, true); window.removeEventListener("popstate", pop); };
  }, [router]);

  // navigateAfterSave: leave without asking, because the changes were just saved.
  useEffect(() => {
    const go = (path: string) => {
      if (!guarded.current) { router.push(path); return; }
      leaving.current = true;
      ignorePop.current = true;
      pending.current = path;
      window.history.back();
    };
    goAfterSave = go;
    return () => { if (goAfterSave === go) goAfterSave = null; };
  }, [router]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (target && !d.open) d.showModal();
    if (!target && d.open) d.close();
  }, [target]);

  function leave() {
    const t = target;
    setTarget(null);
    leaving.current = true;
    ignorePop.current = true;
    if (t === "back") window.history.go(-2); // off our extra entry and the page itself
    else { pending.current = t; window.history.back(); } // off our extra entry, then on to the link
  }

  return (
    <dialog ref={dialog} className="modal" aria-labelledby="unsaved-title" onCancel={() => setTarget(null)} onClick={(e) => { if (e.target === e.currentTarget) setTarget(null); }}>
      <h3 id="unsaved-title" style={{ marginBottom: 8 }}>Leave without saving?</h3>
      <p className="muted" style={{ marginTop: 0 }}>You have changes that have not been saved. If you leave now, they will be lost.</p>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
        <button type="button" className="danger" onClick={leave}>Leave without saving</button>
        <button type="button" className="primary" autoFocus onClick={() => setTarget(null)}>Stay on this page</button>
      </div>
    </dialog>
  );
}
