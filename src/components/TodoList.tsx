"use client";

import { CollapsibleCard } from "@/components/CollapsibleCard";
import { ReorderList, type ReorderItem } from "@/components/Reorder";
import { useEffect, useRef, useState, useTransition } from "react";
import { LocalPageInfo, LocalPager } from "@/components/LocalPager";
import { useRouter } from "next/navigation";
import { Chip } from "@/components/Chip";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DatePicker } from "@/components/DatePicker";
import { FieldError } from "@/components/FieldError";
import { useToast } from "@/components/Toast";
import { fmtDate } from "@/lib/format";
import { TASK_STATUSES, TASK_STATUS_LABEL, TASK_TITLE_MAX, checkTask, dueState, reorderTasks, tasksFor, type TaskRow, type TaskStatus } from "@/lib/tasks";
import { addTask, deleteTask, saveTask, setTaskOrder, setTaskStatus, type TaskResult } from "@/app/(app)/home/task-actions";

const svg = (d: React.ReactNode) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICON = {
  edit: svg(<><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M13.5 6.5l4 4" /></>),
  hold: svg(<><circle cx="12" cy="12" r="8.5" /><path d="M10 9v6M14 9v6" /></>),
  trash: svg(<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />),
  check: svg(<path d="M5 12.5l4.5 4.5L19 7.5" />),
};

const STORE = "fetchspress.todo.pending";
const readStore = (): string[] => { try { const v = JSON.parse(window.localStorage.getItem(STORE) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const writeStore = (ids: string[]) => { try { if (ids.length) window.localStorage.setItem(STORE, JSON.stringify(ids)); else window.localStorage.removeItem(STORE); } catch { /* storage unavailable: completion still saves when leaving normally */ } };

/**
 * The to-do list on Home (decision 175). Tasks have a title, an optional projected due date and a status. Only Open tasks show
 * at first; the tabs switch to On hold and Completed, and anything there can be moved back to Open. The circle crosses a task
 * off: it stays in the Open list with a strikethrough, and can be un-ticked, until the person leaves the page, when the
 * completions are saved by themselves (the ids are also kept in the browser, so a closed tab still saves on the next visit).
 * Changes show at once and are saved in the background; if a save fails the list goes back and says so.
 */
export const TODO_PAGE_SIZES = [6, 12, 24] as const;

export function TodoList({ tasks, today }: { tasks: TaskRow[]; today: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [, startTransition] = useTransition();
  const [items, setItems] = useState<TaskRow[]>(tasks);
  const sig = JSON.stringify(tasks);
  useEffect(() => { setItems(tasks); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState<TaskStatus>("open");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(TODO_PAGE_SIZES[0]); // rows to a page, 6 until the person picks another (decision 195)
  useEffect(() => {
    try { const n = Number(localStorage.getItem("fs:todo-size")); if ((TODO_PAGE_SIZES as readonly number[]).includes(n)) setSize(n); } catch { /* storage blocked: 6 */ }
  }, []);
  const pickSize = (n: number) => { setSize(n); setPage(1); try { localStorage.setItem("fs:todo-size", String(n)); } catch { /* not remembered */ } };
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [fe, setFe] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [eTitle, setETitle] = useState("");
  const [eDue, setEDue] = useState("");
  const [efe, setEfe] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<TaskRow | null>(null);
  // Tasks crossed off but not saved yet; saved when the person leaves the page (decision 175)
  const [pend, setPend] = useState<Set<string>>(new Set());
  const pendRef = useRef<Set<string>>(new Set());
  const setPending = (next: Set<string>) => { pendRef.current = next; setPend(next); writeStore([...next]); };
  const flush = (clearStore: boolean) => {
    const ids = [...pendRef.current];
    if (ids.length === 0) return;
    pendRef.current = new Set();
    if (clearStore) writeStore([]);
    for (const id of ids) void setTaskStatus(id, "completed");
  };
  useEffect(() => {
    // A visit that ended before its completions reached the server: finish them now (only tasks that are still open)
    const saved = readStore();
    if (saved.length) {
      writeStore([]);
      const still = saved.filter((id) => tasks.some((t) => t.id === id && t.status === "open"));
      if (still.length) { void Promise.all(still.map((id) => setTaskStatus(id, "completed"))).then(() => startTransition(() => router.refresh())); }
    }
    const leaving = () => flush(false); // closing the tab or reloading; the ids stay stored until the next visit confirms them
    window.addEventListener("pagehide", leaving);
    return () => { window.removeEventListener("pagehide", leaving); flush(true); }; // moving to another screen inside the app
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const settle = (r: TaskResult, back: TaskRow[]) => {
    if (r.ok) { startTransition(() => router.refresh()); return true; }
    setItems(back);
    toast(r.error ?? "That could not be saved.", { kind: "error" });
    return false;
  };
  const guarded = async (fn: () => Promise<TaskResult>, back: TaskRow[]) => {
    try { return settle(await fn(), back); } catch { setItems(back); toast("The connection was interrupted.", { kind: "error" }); return false; }
  };

  async function add() {
    const c = checkTask(title, due);
    if (!c.ok) { setFe(c.fields); return; }
    setFe({}); setAdding(true);
    try {
      const r = await addTask({ title, due });
      if (r.ok) { setTitle(""); setDue(""); setTab("open"); startTransition(() => router.refresh()); }
      else if (r.fields) setFe(r.fields);
      else toast(r.error ?? "That could not be saved.", { kind: "error" });
    } catch { toast("The connection was interrupted.", { kind: "error" }); }
    finally { setAdding(false); }
  }

  const toggleDone = (t: TaskRow) => { const n = new Set<string>(pendRef.current); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); setPending(n); };
  const unpend = (id: string) => { if (pendRef.current.has(id)) { const n = new Set<string>(pendRef.current); n.delete(id); setPending(n); } };
  const move = (t: TaskRow, status: TaskStatus) => {
    unpend(t.id);
    const back = items;
    setItems((cur) => cur.map((x) => (x.id === t.id ? { ...x, status, completed_at: status === "completed" ? new Date().toISOString() : null } : x)));
    void guarded(() => setTaskStatus(t.id, status), back);
  };
  const startEdit = (t: TaskRow) => { setEditing(t.id); setETitle(t.title); setEDue(t.due_on ?? ""); setEfe({}); };
  async function saveEdit(t: TaskRow) {
    const c = checkTask(eTitle, eDue);
    if (!c.ok) { setEfe(c.fields); return; }
    const back = items;
    setItems((cur) => cur.map((x) => (x.id === t.id ? { ...x, title: c.title, due_on: c.due } : x)));
    setEditing(null);
    await guarded(() => saveTask({ id: t.id, title: eTitle, due: eDue }), back);
  }
  const remove = (t: TaskRow) => {
    unpend(t.id);
    const back = items;
    setAsking(null);
    setItems((cur) => cur.filter((x) => x.id !== t.id));
    void guarded(() => deleteTask(t.id), back);
  };

  const reorder = (ids: string[]) => { // ids are the rows on this page: they swap among the same places in the full order

    const back = items;
    setItems((cur) => reorderTasks(cur, ids));
    void guarded(() => setTaskOrder(ids), back);
  };

  const all = tasksFor(items, tab);
  const pages = Math.max(1, Math.ceil(all.length / size));
  const at = Math.min(page, pages); // the last page can empty out when tasks are completed or deleted
  const shown = all.slice((at - 1) * size, at * size);
  const count = (s: TaskStatus) => items.filter((t) => t.status === s).length;
  const empty: Record<TaskStatus, string> = {
    open: "Nothing open. Add a task above.",
    on_hold: "Nothing on hold.",
    completed: "Nothing completed yet.",
  };

  /** What goes inside one task row; handle is the drag grip (null for Completed rows and while a row is being edited). */
  const rowBody = (t: TaskRow, handle: React.ReactNode) => {
    const ds = tab === "completed" ? "none" : dueState(t.due_on, today);
    if (editing === t.id) {
      return (
                  <div className="tdedit" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(null); } }}>
                    <div className="tdtitle">
                      <input aria-label="Task" autoFocus value={eTitle} className={efe.title ? "invalid" : undefined} onChange={(e) => { setETitle(e.target.value); if (efe.title) setEfe(({ title: _t, ...r }) => r); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void saveEdit(t); } }} />
                      <FieldError message={efe.title} />
                    </div>
                    <div className="tddue">
                      <DatePicker value={eDue} onChange={setEDue} today={today} clearable placeholder="Due date (optional)" ariaLabel="Projected due date" className={efe.due ? "invalid" : undefined} />
                      <FieldError message={efe.due} />
                    </div>
                    <span className="row" style={{ gap: 8 }}>
                      <button type="button" className="primary sm" onClick={() => void saveEdit(t)}>Save</button>
                      <button type="button" className="sm" onClick={() => setEditing(null)}>Cancel</button>
                    </span>
                  </div>
      );
    }
    return (
      <>
        {handle}
                <button
                  type="button" className={`tdcheck${tab === "completed" || pend.has(t.id) ? " on" : ""}`}
                  data-tip={tab === "completed" ? "Move back to Open" : pend.has(t.id) ? "Undo (it is saved as complete when you leave this page)" : "Mark complete"}
                  aria-label={tab === "completed" ? `Move "${t.title}" back to Open` : pend.has(t.id) ? `Undo completing "${t.title}"` : `Mark "${t.title}" complete`}
                  aria-pressed={tab === "completed" ? undefined : pend.has(t.id)}
                  onClick={() => (tab === "completed" ? move(t, "open") : toggleDone(t))}
                >{tab === "completed" || pend.has(t.id) ? ICON.check : null}</button>
                <span className="tdtext">
                  <span className="tdname">{t.title}</span>
                  {tab === "completed"
                    ? <span className="muted small">Completed {t.completed_at ? fmtDate(t.completed_at.slice(0, 10)) : ""}{t.due_on ? ` · was due ${fmtDate(t.due_on)}` : ""}</span>
                    : t.due_on && <span className="small">{ds === "overdue" ? <Chip tone="bad">Overdue · {fmtDate(t.due_on)}</Chip> : ds === "today" ? <Chip tone="warn">Due today</Chip> : <span className="muted">Due {fmtDate(t.due_on)}</span>}</span>}
                </span>
                <span className="tdact">
                  {tab !== "open" && <button type="button" className="sm" onClick={() => move(t, "open")}>Move to Open</button>}
                  {tab === "open" && <button type="button" className="tdico" data-tip="Put on hold" aria-label={`Put "${t.title}" on hold`} onClick={() => move(t, "on_hold")}>{ICON.hold}</button>}
                  {tab !== "completed" && <button type="button" className="tdico" data-tip="Edit" aria-label={`Edit "${t.title}"`} onClick={() => startEdit(t)}>{ICON.edit}</button>}
                  <button type="button" className="tdico danger" data-tip="Delete" aria-label={`Delete "${t.title}"`} onClick={() => setAsking(t)}>{ICON.trash}</button>
                </span>
      </>
    );
  };

  return (
    <CollapsibleCard id="home-todo" heading="To-do" className="todo" label="To-do list" asideOpenOnly hint={`${count("open")} open`}
      aside={
        <div className="seg scrollx" role="group" aria-label="Show tasks">
          {TASK_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={tab === s} onClick={() => { setTab(s); setPage(1); }}>{TASK_STATUS_LABEL[s]} <span className="muted">{count(s)}</span></button>
          ))}
        </div>
      }>

      <form className="todoadd" noValidate onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="tdtitle">
          <input aria-label="New task" placeholder="Add a task" maxLength={TASK_TITLE_MAX + 50} value={title} className={fe.title ? "invalid" : undefined} onChange={(e) => { setTitle(e.target.value); if (fe.title) setFe(({ title: _t, ...r }) => r); }} />
          <FieldError message={fe.title} />
        </div>
        <div className="tddue">
          <DatePicker value={due} onChange={(v) => { setDue(v); if (fe.due) setFe(({ due: _d, ...r }) => r); }} today={today} clearable placeholder="Due date (optional)" ariaLabel="Projected due date" className={fe.due ? "invalid" : undefined} />
          <FieldError message={fe.due} />
        </div>
        <button type="submit" className="primary" disabled={adding}>{adding ? "Adding…" : "Add"}</button>
      </form>

      <LocalPageInfo page={at} pageSize={size} total={all.length} sizes={TODO_PAGE_SIZES} onSize={pickSize} noun="tasks" />
      {shown.length === 0 ? <p className="muted" style={{ margin: "6px 0 0" }}>{empty[tab]}</p> : tab === "completed" ? (
        <ul className="todolist">
          {shown.map((t) => <li key={t.id} className="tdrow done">{rowBody(t, null)}</li>)}
        </ul>
      ) : (
        <ReorderList as="ul" className="todolist" noun="task" onReorder={reorder} items={shown.map((t): ReorderItem => ({
          id: t.id, label: t.title, locked: editing === t.id,
          className: editing === t.id ? "tdrow editing" : `tdrow${pend.has(t.id) ? " done" : ""}`,
          node: (handle) => rowBody(t, handle),
        }))} />
      )}

      <LocalPager page={at} pageSize={size} total={all.length} sizes={TODO_PAGE_SIZES} onPage={setPage} />

      <ConfirmDialog open={asking !== null} heading="Delete this task?" confirmLabel="Delete" danger onConfirm={() => asking && remove(asking)} onCancel={() => setAsking(null)}>
        <p className="muted" style={{ marginTop: 0 }}><b>{asking?.title}</b> will be deleted for good. To keep a record, mark it complete instead.</p>
      </ConfirmDialog>
    </CollapsibleCard>
  );
}
