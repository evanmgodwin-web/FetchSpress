"use client";

import { useEffect, useState, type ReactNode } from "react";
import { moveItem } from "@/lib/reorder";
import { useToast } from "@/components/Toast";

export type SortableItem = { id: string; label: string; node: ReactNode };

/**
 * A list the person can reorder by dragging the grip, or with the up and down buttons (which also work on a phone and with
 * the keyboard). The new order is saved at once through onSave, which returns a message when it fails; a failed save puts the
 * list back as it was and shows the message in a toast.
 */
export function Sortable({ items, onSave, list = false, className }: {
  items: SortableItem[]; onSave: (ids: string[]) => Promise<string | null>; list?: boolean; className?: string;
}) {
  const { toast } = useToast();
  const key = items.map((i) => i.id).join(",");
  const [order, setOrder] = useState<string[]>(items.map((i) => i.id));
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The page sends a fresh list after a save or when something is added or removed.
  useEffect(() => { setOrder(items.map((i) => i.id)); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = new Map(items.map((i) => [i.id, i]));
  const shown = order.map((id) => byId.get(id)).filter((x): x is SortableItem => !!x);

  async function commit(next: string[]) {
    const before = order;
    setOrder(next);
    setSaving(true);
    try {
      const problem = await onSave(next);
      if (problem) { setOrder(before); toast(problem, { kind: "error", persistent: true }); } else toast("Order saved");
    } catch {
      setOrder(before);
      toast("The order could not be saved. Check your connection and try again.", { kind: "error", persistent: true });
    } finally {
      setSaving(false);
    }
  }
  function move(from: number, to: number) {
    if (saving || to < 0 || to >= order.length) return;
    void commit(moveItem(order, from, to));
  }

  const Tag = list ? "ul" : "div";
  const Row = list ? "li" : "div";
  return (
    <Tag className={`sortable${className ? ` ${className}` : ""}`}>
      {shown.map((it, i) => (
        <Row
          key={it.id}
          className={`sortitem${dragId === it.id ? " dragging" : ""}${overId === it.id && dragId !== it.id ? " dropbefore" : ""}`}
          onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverId(it.id); } }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragId && dragId !== it.id) move(order.indexOf(dragId), order.indexOf(it.id));
            setDragId(null); setOverId(null);
          }}
        >
          <span className="sortctl">
            <button type="button" className="sortgrip" draggable={!saving} aria-label={`Drag to move ${it.label}`} data-tip="Drag to reorder"
              onDragStart={(e) => {
                setDragId(it.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", it.id);
                const row = (e.currentTarget as HTMLElement).closest(".sortitem");
                if (row) e.dataTransfer.setDragImage(row, 12, 12);
              }}
              onDragEnd={() => { setDragId(null); setOverId(null); }}>⠿</button>
            <button type="button" className="sortarrow" disabled={saving || i === 0} aria-label={`Move ${it.label} up`} onClick={() => move(i, i - 1)}>▲</button>
            <button type="button" className="sortarrow" disabled={saving || i === shown.length - 1} aria-label={`Move ${it.label} down`} onClick={() => move(i, i + 1)}>▼</button>
          </span>
          <div className="sortbody">{it.node}</div>
        </Row>
      ))}
    </Tag>
  );
}
