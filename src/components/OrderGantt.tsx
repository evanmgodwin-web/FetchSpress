"use client";

import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/Switch";
import { Avatar } from "@/components/Avatar";
import { OrderDrawer, type BoardOrder } from "@/components/OrderBoard";
import { fmtDate } from "@/lib/format";
import { paceLine } from "@/lib/orderBoard";
import { ganttRows, sortGantt } from "@/lib/orderGantt";
import { searchAttrs } from "@/lib/liveSearch";

/**
 * The Orders Gantt chart (decision 215): a bar per order on one shared time line. The solid part is the time the order has really
 * taken (to today, or to delivery), the hatched part is what is projected to remain at the supplier's typical pace, red is time past
 * that, and a diamond marks the supplier's own estimate. Selecting a bar or its label opens the same drawer as the board.
 */
export function OrderGantt({ orders, currency, today, query = "" }: { orders: BoardOrder[]; currency: string; today: string; query?: string }) {
  const [sel, setSel] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  // Delivered orders can be hidden (the choice is remembered in this browser); the time line then fits the open work only.
  const [hideDone, setHideDone] = useState(false);
  useEffect(() => { try { setHideDone(localStorage.getItem("gantt.hideDelivered") === "1"); } catch { /* storage unavailable */ } }, []);
  const toggleDone = (v: boolean) => { setHideDone(v); try { localStorage.setItem("gantt.hideDelivered", v ? "1" : "0"); } catch { /* storage unavailable */ } };
  const delivered = orders.filter((x) => x.status === "delivered").length;
  const sorted = sortGantt(hideDone ? orders.filter((x) => x.status !== "delivered") : orders);
  const { rows, scale } = ganttRows(sorted.map((o) => ({ id: o.id, status: o.status, start: o.start, deliveredOn: o.deliveredOn, pace: o.pace })), today);
  const byId = new Map(orders.map((o) => [o.id, o]));
  const o = sel ? byId.get(sel) ?? null : null;
  // The time line is wide enough to scroll sideways (about 16px a day); it opens with today in view.
  const width = Math.max(880, 240 + Math.round(scale.days * 16));
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = Math.max(0, 240 + (scale.todayPos / 100) * (width - 240) - el.clientWidth * 0.4);
  }, [scale.todayPos, width]);

  // The scrollbars are hidden, so a mouse can also drag the chart to move around it (a click without movement still selects).
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !box.current) return;
    drag.current = { x: e.clientX, y: e.clientY, left: box.current.scrollLeft, top: box.current.scrollTop, moved: false };
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; const el = box.current;
    if (!d || !el) return;
    const dx = e.clientX - d.x; const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    if (!d.moved) { d.moved = true; el.setPointerCapture(e.pointerId); el.classList.add("panning"); }
    el.scrollLeft = d.left - dx; el.scrollTop = d.top - dy;
  };
  const up = () => { box.current?.classList.remove("panning"); };
  const swallow = (e: React.MouseEvent) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault(); } drag.current = null; };

  return (
    <>
      <div className="gtop">
      <ul className="glegend" aria-label="How to read the chart">
        <li><i className="gk real" />Time taken</li>
        <li><i className="gk rest" />Projected remaining</li>
        <li><i className="gk over" />Past the typical</li>
        <li><i className="gk tick" />Typical end</li>
        <li><i className="gk plan" />Supplier estimate</li>
        <li><i className="gk today" />Today</li>
      </ul>
      {delivered > 0 && (
        <Switch checked={hideDone} onChange={toggleDone} label="Hide delivered" count={delivered} />
      )}
      </div>
      {sorted.length === 0 && <div className="empty">Every order shown here is delivered. Untick Hide delivered to see them.</div>}
      <div className="gantt" ref={box} role="group" aria-label="Orders on a time line" tabIndex={0}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClickCapture={swallow}>
        <div className="gwrap" style={{ width }}>
          <div className="grow ghead">
            <div className="glabel muted small">Order</div>
            <div className="gtrack axis">
              {scale.ticks.map((t) => <span key={t.pos} className="gtick" style={{ left: `${t.pos}%` }}>{t.label}</span>)}
            </div>
          </div>
          <div className="gbody">
            <div className="goverlay" aria-hidden="true">
              {scale.ticks.map((t) => <i key={t.pos} className="gline" style={{ left: `${t.pos}%` }} />)}
              <i className="gnow" style={{ left: `${scale.todayPos}%` }}><b>Today</b></i>
            </div>
            {rows.map((r) => {
              const ord = byId.get(r.id) as BoardOrder;
              const open = r.status !== "delivered" && r.status !== "canceled";
              const solid = Math.max(0.6, r.realEndPos - r.startPos);
              const tone = r.status === "delivered" ? (r.pace.state === "done_slow" ? "slow" : "fast") : "open";
              return (
                <div className={`grow${r.id === sel ? " on" : ""}`} key={r.id} {...searchAttrs(ord.hay, query)}>
                  <button type="button" className="glabel" onClick={() => setSel(r.id === sel ? null : r.id)} aria-pressed={r.id === sel}>
                    <span className="gsup"><Avatar name={ord.supplier} /><b className="mono">{ord.number}</b><span className="muted">{ord.supplier}</span></span>
                    <small className="muted">{open ? ord.status === "pending" ? "Pending" : paceLine(r.pace) : r.pace.elapsed !== null ? `${r.pace.elapsed} days · ${paceLine(r.pace)}` : "Delivered"}</small>
                  </button>
                  <div className="gtrack" onClick={() => setSel(r.id === sel ? null : r.id)} role="presentation"
                    data-tip={`${ord.number} · ${fmtDate(r.start)}${(r.pace.arrival ?? r.pace.projectedEnd) && open ? ` to ${fmtDate((r.pace.arrival ?? r.pace.projectedEnd) as string)} (projected)` : r.deliveredOn ? ` to ${fmtDate(r.deliveredOn)}` : ""}`}>
                    {ord.status === "pending" ? (
                      <span className="gbar pend" style={{ left: `${r.startPos}%`, width: `${Math.max(1.5, (r.plannedPos ?? r.startPos + 4) - r.startPos)}%` }} />
                    ) : (
                      <>
                        <span className={`gbar real ${tone}${r.remaining || r.over ? " join" : ""}`} style={{ left: `${r.startPos}%`, width: `${r.over ? Math.max(0.6, r.over[0] - r.startPos) : solid}%` }} />
                        {r.remaining && <span className="gbar rest" style={{ left: `${r.remaining[0]}%`, width: `${r.remaining[1] - r.remaining[0]}%` }} />}
                        {r.over && <span className="gbar over" style={{ left: `${r.over[0]}%`, width: `${r.over[1] - r.over[0]}%` }} />}
                      </>
                    )}
                    {r.typicalPos !== null && r.status !== "pending" && <i className="gend" style={{ left: `${r.typicalPos}%` }} />}
                    {r.plannedPos !== null && <i className="gplan" style={{ left: `${r.plannedPos}%` }} />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <OrderDrawer o={o} cur={currency} onClose={() => setSel(null)} />
    </>
  );
}
