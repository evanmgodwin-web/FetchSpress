"use client";

/**
 * "Show all N things" under a shortened list, and "Show fewer" once open (decision 276; registered in docs/Design-System.md).
 * Nothing shows when the whole list already fits.
 */
export function ShowAll({ total, preview, noun, open, onToggle }: { total: number; preview: number; /** Plural: "orders". */ noun: string; open: boolean; onToggle: () => void }) {
  if (total <= preview) return null;
  return <button type="button" className="linkbtn foldmore" aria-expanded={open} onClick={onToggle}>{open ? "Show fewer" : `Show all ${total.toLocaleString("en-US")} ${noun}`}</button>;
}
