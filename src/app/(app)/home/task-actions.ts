"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { friendlyDbError } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";
import { checkTask, TASK_STATUSES, type TaskStatus } from "@/lib/tasks";

export type TaskResult = { ok: true } | { ok: false; error?: string; fields?: Record<string, string> };

const done = (): TaskResult => { revalidatePath("/home"); return { ok: true }; };

/** Adds a task to the Home to-do list (decision 175). */
export async function addTask(input: { title: string; due: string }): Promise<TaskResult> {
  const c = checkTask(input?.title, input?.due);
  if (!c.ok) return { ok: false, fields: c.fields };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from("tasks").insert({ workspace_id: workspace.id, title: c.title, due_on: c.due });
  if (error) return { ok: false, error: friendlyDbError(error, "This task") };
  return done();
}

/** Changes a task's title and due date. */
export async function saveTask(input: { id: string; title: string; due: string }): Promise<TaskResult> {
  const id = String(input?.id ?? "");
  if (!UUID_RE.test(id)) return { ok: false, error: "That task could not be found." };
  const c = checkTask(input.title, input.due);
  if (!c.ok) return { ok: false, fields: c.fields };
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("tasks").update({ title: c.title, due_on: c.due }).eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This task") };
  return done();
}

/** Moves a task between Open, On hold and Completed. */
export async function setTaskStatus(id: string, status: string): Promise<TaskResult> {
  if (!UUID_RE.test(id)) return { ok: false, error: "That task could not be found." };
  if (!(TASK_STATUSES as readonly string[]).includes(status)) return { ok: false, error: "That status is not available." };
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("tasks").update({ status: status as TaskStatus }).eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This task") };
  return done();
}

/** Deletes a task for good. */
export async function deleteTask(id: string): Promise<TaskResult> {
  if (!UUID_RE.test(id)) return { ok: false, error: "That task could not be found." };
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("tasks").delete().eq("id", id);
  if (error) return { ok: false, error: friendlyDbError(error, "This task") };
  return done();
}

/** Saves a new order for Open or On hold tasks (decision 187): the ids in the order they now show. */
export async function setTaskOrder(ids: string[]): Promise<TaskResult> {
  const list = Array.isArray(ids) ? ids.map(String) : [];
  if (list.length === 0 || list.length > 500 || list.some((id) => !UUID_RE.test(id)) || new Set(list).size !== list.length) return { ok: false, error: "That order could not be saved." };
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.rpc("reorder_tasks", { p_ids: list });
  if (error) return { ok: false, error: friendlyDbError(error, "This order") };
  return done();
}
