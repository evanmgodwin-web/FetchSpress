"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";

type Props = {
  label: string;
  /** The read-only value. Pass null (or leave it out) for "no value yet": a dash is shown. */
  children?: React.ReactNode;
  /** Registry key of the server action that saves it (see src/app/in-place.ts). */
  action: string;
  success: string;
  /** Hidden fields the action needs, for example { order_id }. */
  hidden: Record<string, string>;
  /** The input (or inputs) shown while editing. Remount each time, so it always starts from the saved value. */
  field: React.ReactNode;
  /** False shows the value with no pencil (the item is locked). */
  canEdit?: boolean;
  /** The card's own heading already names the field, so the label column is left out. */
  hideLabel?: boolean;
};

/**
 * One line of a read-only details card that can be edited on its own (decision 127): the value is plain text; a pencil
 * appears to the right when the pointer is over the line (always on a phone, and when it has keyboard focus). Choosing it
 * swaps the value for the input with Save and Cancel; Enter saves, Esc cancels. Renders a <dt>/<dd> pair for a `.kv` list.
 */
export function InlineEdit({ label, children, action, success, hidden, field, canEdit = true, hideLabel = false }: Props) {
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    if (editing) box.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button.datefield")?.focus();
  }, [editing]);

  const empty = children === null || children === undefined || children === "";
  return (
    <>
      <dt className={hideLabel ? "sr" : undefined}>{label}</dt>
      <dd ref={box} className={`ie${editing ? " editing" : ""}`}>
        {editing ? (
          <ActionForm
            name={action} success={success} className="ieform" guard onDone={() => setEditing(false)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(false); } }}
          >
            {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <div className="iefield">{field}</div>
            <div className="ieact">
              <button type="submit" className="primary sm">Save</button>
              <button type="button" className="sm" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </ActionForm>
        ) : (
          <>
            <span className="ieval">{empty ? <span className="muted">—</span> : children}</span>
            {canEdit && (
              <button type="button" className="ieedit" data-tip={`Edit ${label.toLowerCase()}`} aria-label={`Edit ${label.toLowerCase()}`} onClick={() => setEditing(true)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M14.5 7.5l2 2" /></svg>
              </button>
            )}
          </>
        )}
      </dd>
    </>
  );
}
