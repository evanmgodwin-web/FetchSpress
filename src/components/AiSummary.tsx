"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { generateSummary } from "@/app/(app)/home/summary-actions";
import { addTask } from "@/app/(app)/home/task-actions";
import { Carousel } from "@/components/Carousel";
import { useToast } from "@/components/Toast";
import type { Entity, Insight } from "@/lib/aiSummary";

const NOTE_KEY = "fs:ai-note";
const href = (e: Entity) => (e.kind === "order" ? `/orders/${e.id}` : e.kind === "product" ? `/catalogue/${e.id}` : `/suppliers/${e.id}`);

/**
 * The Daily summary card body (decision 181). Shows today's AI summary when there is one. When there is not, it shows the
 * fixed-rule summary straight away and asks for the AI one in the background, then swaps it in. If the AI is off or fails,
 * the fixed-rule summary simply stays.
 */
export function AiSummary({ initial, enabled, fallback, tasksReady }: { initial: { insights: Insight[]; generatedAt: string } | null; enabled: boolean; fallback: ReactNode[]; tasksReady: boolean }) {
  const [data, setData] = useState(initial);
  const [status, setStatus] = useState<"idle" | "working" | "failed">("idle");
  const [why, setWhy] = useState("");
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const asked = useRef(false);
  const [noteOpen, setNoteOpen] = useState(false); // the AI privacy note: shown until dismissed on this device (decision 182)
  const { toast } = useToast();

  async function run(force: boolean) {
    setStatus("working"); setWhy("");
    try {
      const r = await generateSummary(force);
      if (r.ok) { setData({ insights: r.insights, generatedAt: r.generatedAt }); setAdded(new Set()); setStatus("idle"); }
      else { setStatus("failed"); setWhy(r.error); if (force) toast(r.error, { kind: "error" }); }
    } catch {
      // the request itself was cut off (for example the server ran out of time): say so instead of waiting forever
      setStatus("failed"); setWhy("The AI summary took too long or the connection was interrupted.");
    }
  }
  useEffect(() => {
    try { if (enabled && localStorage.getItem(NOTE_KEY) !== "1") setNoteOpen(true); } catch { if (enabled) setNoteOpen(true); }
  }, [enabled]);
  function dismissNote() {
    setNoteOpen(false);
    try { localStorage.setItem(NOTE_KEY, "1"); } catch { /* storage blocked: the note just comes back next visit */ }
  }
  const note = noteOpen && (
    <div className="ai-note" role="note">
      <div>
        <b>About the AI summary</b>
        <p>To write it, FetchSpress sends your business figures to Anthropic&apos;s Claude: orders, totals, balances, supplier and product names, payments due and your open to-do titles. It does not send email addresses, people&apos;s names or notes. AI can make mistakes, so check the figures before acting on a suggestion.</p>
      </div>
      <button type="button" className="sm" onClick={dismissNote}>Got it</button>
    </div>
  );
  useEffect(() => {
    if (enabled && !initial && !asked.current) { asked.current = true; void run(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addToTodo(i: number, title: string) {
    start(async () => {
      const r = await addTask({ title, due: "" });
      if (r.ok) setAdded((s) => new Set(s).add(i)); else toast(r.error ?? "That task could not be added.", { kind: "error" });
    });
  }

  if (!data) {
    return (
      <>
        {enabled && status === "working" && <p className="muted small" role="status" style={{ margin: "0 0 8px" }}>Writing today&apos;s AI summary…</p>}
        {enabled && status === "failed" && (
          <p className="muted small" role="status" style={{ margin: "0 0 8px" }}>
            {why || "The AI summary is not available right now."} Showing the standard summary. <button type="button" className="linkbtn" onClick={() => void run(false)}>Try again</button>
          </p>
        )}
        <Carousel label="Daily summary" noun="summary" slides={fallback.map((x) => <p className="car-plain">{x}</p>)} />
        {note}
      </>
    );
  }
  const when = new Date(data.generatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <>
      <Carousel label="Daily summary" noun="insight" slides={data.insights.map((x, i) => (
        <div key={i} className="aisum-card">
          <p className="ai-eyebrow"><span aria-hidden="true">✦</span> Insight {i + 1}</p>
          <p className="ai-title">{x.title}</p>
          {x.why && <p className="ai-why muted">{x.why}</p>}
          {x.next && <p className="ai-next"><b>Next:</b> {x.next}</p>}
          <div className="ai-row">
            {x.links.map((e) => <Link key={e.id} href={href(e)} className={e.kind === "order" ? "mono" : undefined}>{e.label}</Link>)}
            {tasksReady && x.todo && (added.has(i)
              ? <span className="muted small ai-added">Added to to-do</span>
              : <button type="button" className="sm" disabled={pending} onClick={() => addToTodo(i, x.todo)} data-tip={x.todo}>Add to to-do</button>)}
          </div>
        </div>
      ))} />
      <div className="ai-foot muted small">
        <span>Written by AI at {when} from your orders, payments and stock. Check figures before acting.</span>
        <button type="button" className="linkbtn" disabled={status === "working"} onClick={() => void run(true)}>{status === "working" ? "Refreshing…" : "Refresh"}</button>
      </div>
      {note}
    </>
  );
}
