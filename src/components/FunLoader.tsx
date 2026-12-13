"use client";

import { useEffect, useState } from "react";
import { funMessage, funPercent, type FunKind } from "@/lib/fun";

/**
 * The app's one loading animation (decision 91): a ball being fetched, with a line that says what is happening and a
 * playful second line that changes every couple of seconds. Give it done and total when the amount of work is known,
 * and it shows progress; leave them out and the ball just bounces along. Use it anywhere the person waits longer
 * than a moment (uploads, imports, long saves) and list the screen in docs/Loading-Animations.md.
 */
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
        {pct === null ? <span className="funball" /> : (
          <>
            <span className="funfill" style={{ width: `${pct}%` }} />
            <span className="funball" style={{ left: `calc(${pct}% - 7px)` }} />
          </>
        )}
      </div>
      <div className="funtext">
        <b>{label}{pct !== null && done !== undefined && total !== undefined ? ` · ${done} of ${total}` : ""}</b>
        <span className="funmsg" key={tick}>{funMessage(kind, tick)}</span>
      </div>
    </div>
  );
}
