"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** The values of a form as one string, so two moments can be compared. Files count by name and size. */
function snapshot(form: HTMLFormElement): string {
  return JSON.stringify(Array.from(new FormData(form).entries()).map(([k, v]) => [k, typeof v === "string" ? v : `file:${v.name}:${v.size}`]));
}

/**
 * Tells whether the values in a form differ from what they were when the screen opened (backlog 46, decision 118). Works with plain
 * uncontrolled inputs. After a save that stays on the page, call `markClean` so what is now on screen counts as saved.
 * Pass `enabled` false to switch it off.
 */
export function useFormDirty(ref: RefObject<HTMLFormElement | null>, enabled = true) {
  const [dirty, setDirty] = useState(false);
  const base = useRef<string | null>(null);

  useEffect(() => {
    const f = ref.current;
    if (!f || !enabled) return;
    base.current = snapshot(f);
    const check = () => setDirty(base.current !== null && snapshot(f) !== base.current);
    const afterReset = () => { setTimeout(check, 0); };
    // A form in a dialog: closing the dialog (saved or cancelled) ends the editing, so what is left in the boxes is not "unsaved work".
    const dlg = f.closest("dialog");
    const closed = () => { base.current = snapshot(f); setDirty(false); };
    dlg?.addEventListener("close", closed);
    f.addEventListener("input", check);
    f.addEventListener("change", check);
    f.addEventListener("reset", afterReset);
    return () => { dlg?.removeEventListener("close", closed); f.removeEventListener("input", check); f.removeEventListener("change", check); f.removeEventListener("reset", afterReset); };
  }, [ref, enabled]);

  // After a save the values now on screen become the new starting point.
  const markClean = useCallback(() => {
    const f = ref.current;
    if (f) base.current = snapshot(f);
    setDirty(false);
  }, [ref]);

  return { dirty: enabled && dirty, markClean };
}
