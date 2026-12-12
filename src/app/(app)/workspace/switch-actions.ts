"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { UUID_RE } from "@/lib/format";
import { WORKSPACE_COOKIE, requireWorkspace } from "@/lib/workspace";

/** Switches the app to another workspace the person belongs to, then opens its home page. */
export async function switchWorkspace(formData: FormData): Promise<void> {
  const id = String(formData.get("workspace_id") ?? "");
  const { workspaces } = await requireWorkspace();
  // Only a workspace the person belongs to can be chosen (the list comes from row-level security).
  if (UUID_RE.test(id) && workspaces.some((w) => w.id === id)) {
    (await cookies()).set(WORKSPACE_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect("/home");
}
