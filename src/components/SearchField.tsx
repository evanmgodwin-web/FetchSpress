"use client";

import { useRef } from "react";

/**
 * The type-to-search box above a list of results to pick from (New order, the price book; decision 276). Once something is typed it has a
 * close button that empties it, which closes the results; Esc does the same. Anything already ticked or added stays.
 */
export function SearchField({ value, onChange, name, placeholder, disabled }: { value: string; onChange: (v: string) => void; name?: string; placeholder?: string; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const clear = () => { onChange(""); ref.current?.focus(); };
  return (
    <span className="searchfield">
      <input ref={ref} name={name} value={value} placeholder={placeholder} disabled={disabled} autoComplete="off" onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
          if (e.key === "Escape" && value) { e.preventDefault(); e.stopPropagation(); clear(); } // the pop-up stays open
        }} />
      {value && (
        <button type="button" className="sfclose" aria-label="Close search" onClick={(e) => { e.preventDefault(); clear(); }}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
      )}
    </span>
  );
}
