"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";

const EVENT = "fs:edit-lines";

/** "Edit products" in the Products heading of an order. */
export function EditLinesButton() {
  return <Button onClick={() => window.dispatchEvent(new Event(EVENT))}>Edit products</Button>;
}

/** The order's products as a list, swapped for the editor on request. The editor stays mounted once opened, so typed values are kept. */
export function EditableLines({ list, editor }: { list: ReactNode; editor: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [used, setUsed] = useState(false);
  useEffect(() => {
    const open = () => { setEditing(true); setUsed(true); };
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, []);
  return (
    <>
      <div hidden={editing}>{list}</div>
      {used && (
        <div hidden={!editing}>
          {editor}
          <div style={{ marginTop: 8 }}><button type="button" className="linkbtn" onClick={() => setEditing(false)}>Done editing</button></div>
        </div>
      )}
    </>
  );
}
