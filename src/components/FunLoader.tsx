"use client";

import { useEffect, useState } from "react";
import { funMessage, funPercent, type FunKind } from "@/lib/fun";

/**
 * The app's one loading animation (decision 91): a delivery truck driving along the road with cartons tumbling out of the back and staying on the road behind it, with a line that says what is happening and a
 * playful second line that changes every couple of seconds. Give it done and total when the amount of work is known,
 * and it shows progress; leave them out and the truck just keeps driving. Use it anywhere the person waits longer
 * than a moment (uploads, imports, long saves) and list the screen in docs/Loading-Animations.md.
 */
const DROP_POINTS = [18, 42, 66, 88]; // how far along (in percent) the truck drops a carton, when progress is known

export function FunLoader({ kind = "work", label, done, total, compact }: { kind?: FunKind; label: string; done?: number; total?: number; compact?: boolean }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 2400);
    return () => window.clearInterval(t);
  }, []);
  const pct = funPercent(done, total);
  return (
    <div className={`fun${compact ? " compact" : ""}`} role="status" aria-live="polite">
      <div className={`funlane${pct === null ? " free" : ""}`} aria-hidden="true">
        {pct !== null && <span className="funfill" style={{ width: `${pct}%` }} />}
        {/* Cartons that have fallen out stay on the road where they landed; the truck drives on without them. */}
        {pct === null
          ? <><i className="groundbox gfa" /><i className="groundbox gfb" /></>
          : DROP_POINTS.filter((d) => pct >= d).map((d) => <i key={d} className="groundbox once" style={{ left: `calc(${d}% - ${(d * 0.46 + 12).toFixed(1)}px)` }} />)}
        <span className="funtruck" style={pct === null ? undefined : { left: `calc(${pct}% - ${(pct * 0.46).toFixed(1)}px)` }}>
          <svg width="46" height="26" viewBox="0 0 46 26" focusable="false">
            <rect x="0" y="2" width="29" height="16" rx="2" fill="var(--accent)" />
            <path d="M31 8h8l6 6v4H31z" fill="var(--accent)" opacity=".8" />
            <path d="M33 10h5l3 4h-8z" fill="var(--surface2)" />
            <circle cx="10" cy="20" r="4.5" fill="#333" /><circle cx="10" cy="20" r="1.6" fill="#bbb" />
            <circle cx="37" cy="20" r="4.5" fill="#333" /><circle cx="37" cy="20" r="1.6" fill="#bbb" />
          </svg>
        </span>
      </div>
      <div className="funtext">
        <b>{label}{pct !== null && done !== undefined && total !== undefined ? ` · ${done} of ${total}` : ""}</b>
        <span className="funmsg" key={tick}>{funMessage(kind, tick)}</span>
      </div>
    </div>
  );
}
