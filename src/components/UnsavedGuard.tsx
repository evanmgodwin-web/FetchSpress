"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

/*
 * Warns before someone walks away from a screen with changes that are not saved (decision 118, extended in 140).
 *
 * Any number of forms on a screen can have unsaved changes at the same time, so the work is split in two:
 *  - <UnsavedGuard dirty={...} /> is what a form renders. It only reports "I have unsaved changes" (or not) to a small shared list.
 *  - <UnsavedController /> is mounted once, in the app layout, and does the actual guarding while anything on that list is unsaved.
 * It catches the three ways out: a link inside the app and the browser's Back button (both show the "Leave without saving?" dialog),
 * and closing or refreshing the tab (the browser's own warning, whose text cannot be changed). Next.js has no built-in way to stop a
 * page change, so links are caught on click, and Back is caught by keeping one extra history entry while something is unsaved.
 * Nothing here runs while everything is clean.
 */

const sources = new Map<string, boolean>();
const listeners = new Set<() => void>();
let unsaved = false;
function report(id: string, dirty: boolean) {
  if (dirty) sources.set(id, true); else sources.delete(id);
  const now = sources.size > 0;
  if (now !== unsaved) { unsaved = now; listeners.forEach((l) => l()); }
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Render this in a form (or editor) with `dirty` true while it holds changes that are not saved. */
export function UnsavedGuard({ dirty }: { dirty: boolean }) {
  const id = useId();
  useEffect(() => { report(id, dirty); }, [id, dirty]);
  useEffect(() => () => report(id, false), [id]);
  return null;
}

let goAfterSave: ((path: string) => void) | null = null;

/**
 * Opens another screen once a save has worked. Use this instead of router.push on a screen that has an UnsavedGuard: it steps off the
 * extra history entry first, so the save is not treated as walking away and the Back button is not left pointing at a stale form.
 */
export function navigateAfterSave(router: { push: (path: string) => void }, path: string) {
  if (goAfterSave) goAfterSave(path); else router.push(path);
}

export function UnsavedController() {
  const router = useRouter();
  const dirty = useSyncExternalStore(subscribe, () => unsaved, () => false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<string | null>(null); // a path, or "back"
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const guarded = useRef(false); // an extra history entry is in place
  const guardedAt = useRef(""); // the address the extra entry was added on
  const ignorePop = useRef(false); // the next Back/forward event was caused by us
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
    if (dirty && !guarded.current) { window.history.pushState(window.history.state, "", window.location.href); guarded.current = true; guardedAt.current = window.location.href; }
    if (!dirty && guarded.current && !leaving.current) {
      guarded.current = false;
      // Everything was saved or put back: take the extra entry away. If the screen already changed some other way, leave history alone.
      if (window.location.href === guardedAt.current) { ignorePop.current = true; window.history.back(); }
    }
  }, [dirty]);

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
    // The browser's Back button: put the page back and ask. Our own history moves are recognised and let through.
    const pop = () => {
      if (ignorePop.current) {
        ignorePop.current = false;
        if (leaving.current) { leaving.current = false; guarded.current = false; }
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
      // Replace our extra history entry with the destination: the Back button then behaves as if the form had never been guarded,
      // and nothing waits on a browser Back event that Next.js is also handling.
      guarded.current = false;
      router.replace(path);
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
    if (t === "back") {
      leaving.current = true;
      ignorePop.current = true;
      window.history.go(-2); // off our extra entry and the page itself
    } else if (t) {
      guarded.current = false;
      router.replace(t); // the destination takes the place of our extra entry
    }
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
