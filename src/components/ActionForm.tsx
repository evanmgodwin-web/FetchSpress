"use client";

import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { runInPlace } from "@/app/in-place";
import { useToast } from "@/components/Toast";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { Ask } from "@/lib/passedDates";
import { clearFieldErrors, showFieldErrors } from "@/lib/fieldErrorsDom";
import { UnsavedGuard, navigateAfterSave } from "@/components/UnsavedGuard";
import { useFormDirty } from "@/lib/useFormDirty";

type Props = {
  /** Registry key of the server action, for example "orders.saveCharge" (see src/app/in-place.ts). */
  name: string;
  /** Toast text on success when the action gives none. Leave out for a silent save. */
  success?: string;
  /** Clear the form after a successful save (add forms). */
  reset?: boolean;
  /** Runs after a successful save that stays on the page (for example to close an editor). */
  onDone?: () => void;
  /** Runs when the save did not go through (an error was shown). */
  onError?: () => void;
  /** Runs after every attempt, saved or not. */
  onSettled?: () => void;
  /** Ask before leaving with typed changes that are not saved (decision 118). Use on forms with several fields. */
  guard?: boolean;
  innerRef?: React.Ref<HTMLFormElement>;
  id?: string; className?: string; style?: React.CSSProperties; onKeyDown?: (e: React.KeyboardEvent<HTMLFormElement>) => void;
  children?: React.ReactNode;
};

/**
 * A form that saves in place (decision 86): no page reload, the scroll position stays, only the data that changed is
 * refreshed, a toast confirms, and an error keeps everything typed. A save that belongs on another page opens it.
 */
export function ActionForm({ name, success, reset, onDone, onError, onSettled, guard, innerRef, id, className, style, onKeyDown, children }: Props) {
  const router = useRouter();
  const from = usePathname();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  // A save that needs an answer first (decision 301): the question, and what was about to be saved.
  const [asking, setAsking] = useState<{ ask: Ask; node: HTMLFormElement; data: FormData; key: string; done?: string } | null>(null);
  const own = useRef<HTMLFormElement | null>(null);
  const { dirty, markClean } = useFormDirty(own, !!guard);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const node = e.currentTarget;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    let data: FormData;
    try { data = new FormData(node, submitter); } catch { data = new FormData(node); }
    // A button can run a different action (and say what to confirm) with data-action and data-success.
    await save(node, data, submitter?.dataset?.action || name, submitter?.dataset?.success);
  }

  async function save(node: HTMLFormElement, data: FormData, key: string, done?: string) {
    setBusy(true);
    try {
      const res = await runInPlace(key, from, data);
      clearFieldErrors(node);
      if (!res.ok && res.ask) { setAsking({ ask: res.ask, node, data, key, done }); return; }
      if (!res.ok) {
        // Problems with fields are shown on the fields, all at once; anything else is a toast (decision 107).
        const leftover = res.fields ? showFieldErrors(node, res.fields) : [res.error];
        if (leftover.length) toast(leftover.join(" "), { kind: "error", persistent: true });
        onError?.();
        return;
      }
      const text = res.message ?? done ?? success;
      if (text) toast(text);
      if (res.redirectTo) { navigateAfterSave(router, res.redirectTo); return; }
      if (reset) node.reset();
      markClean();
      (node.closest("dialog") as HTMLDialogElement | null)?.close(); // a form in a dialog closes it once saved
      router.refresh();
      onDone?.();
    } catch {
      toast("That did not save. Check your connection and try again.", { kind: "error", persistent: true });
      onError?.();
    } finally {
      setBusy(false);
      onSettled?.();
    }
  }

  const setRef = (n: HTMLFormElement | null) => {
    own.current = n;
    if (typeof innerRef === "function") innerRef(n);
    else if (innerRef) (innerRef as React.MutableRefObject<HTMLFormElement | null>).current = n;
  };
  function answer(value: "update" | "keep") {
    const a = asking;
    setAsking(null);
    if (!a) return;
    a.data.set(a.ask.field, value);
    void save(a.node, a.data, a.key, a.done);
  }

  return (
    <>
      <form ref={setRef} id={id} className={className} style={style} onKeyDown={onKeyDown} onSubmit={submit} noValidate aria-busy={busy || undefined}>{children}</form>
      {guard && <UnsavedGuard dirty={dirty} />}
      {asking && (
        <ConfirmDialog open heading={asking.ask.heading} confirmLabel={asking.ask.yes} secondaryLabel={asking.ask.no} onConfirm={() => answer("update")} onSecondary={() => answer("keep")} onCancel={() => setAsking(null)}>
          <p className="muted small">{asking.ask.body}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
