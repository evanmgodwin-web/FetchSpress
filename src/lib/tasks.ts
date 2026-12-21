/** Rules for the Home to-do list (decision 175). Shared by the screen and the server actions. */
export const TASK_STATUSES = ["open", "on_hold", "completed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { open: "Open", on_hold: "On hold", completed: "Completed" };
export type TaskRow = { id: string; title: string; due_on: string | null; status: TaskStatus; completed_at: string | null; created_at: string };

export const TASK_TITLE_MAX = 300;

/** Checks a title and an optional due date (YYYY-MM-DD or blank). Every problem is returned at once, keyed by field. */
export function checkTask(title: unknown, due: unknown): { ok: true; title: string; due: string | null } | { ok: false; fields: Record<string, string> } {
  const t = String(title ?? "").trim();
  const d = String(due ?? "").trim();
  const fields: Record<string, string> = {};
  if (t === "") fields.title = "Enter what needs to be done.";
  else if (t.length > TASK_TITLE_MAX) fields.title = `Keep it to ${TASK_TITLE_MAX} characters or fewer.`;
  if (d !== "") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    const ok = !!m && (() => { const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]; })();
    if (!ok) fields.due = "Choose a real date.";
  }
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, title: t, due: d === "" ? null : d };
}

/** The tasks shown under one tab, in the order they should appear: soonest due first (no date last) for Open and On hold, most recently completed first for Completed. */
export function tasksFor(all: TaskRow[], status: TaskStatus): TaskRow[] {
  const rows = all.filter((t) => t.status === status);
  if (status === "completed") return rows.sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "") || b.created_at.localeCompare(a.created_at));
  return rows.sort((a, b) => (a.due_on ?? "9999-12-31").localeCompare(b.due_on ?? "9999-12-31") || a.created_at.localeCompare(b.created_at));
}

/** How a due date relates to today, for the chip beside a task. */
export function dueState(due: string | null, today: string): "none" | "overdue" | "today" | "later" {
  if (!due) return "none";
  return due < today ? "overdue" : due === today ? "today" : "later";
}
