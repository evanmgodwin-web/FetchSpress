import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { pickWorkspace } from "@/lib/workspacePick";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export type Workspace = { id: string; name: string; currency: string; timezone: string };

/** Remembers which of a person's workspaces they last chose. Not a permission: only workspaces the person belongs to are ever listed. */
export const WORKSPACE_COOKIE = "fs_workspace";

/**
 * (Decision 90: worked out once per request. The page layout and the page both ask for it, and the sign-in check and the
 * workspace lookup are network calls, so the second ask now reuses the first answer.)
 *
 * The signed-in user and the workspace they are working in: the one they last chose (cookie) if they still belong to it,
 * otherwise the first by name. `workspaces` lists every workspace they belong to. Sends signed-out users to /login and
 * new users to /onboarding.
 */
export const requireWorkspace = cache(async function requireWorkspace() {
  if (!getSupabaseConfig()) redirect("/login"); // the login page explains how to connect Supabase
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const load = () => supabase.from("workspaces").select("id, name, currency, timezone").order("name");
  let { data, error } = await load();
  if (error) throw new Error(`Could not load your workspace: ${error.message}`);
  // No workspace yet: the person may have been invited by email (decision 74). Join if so, then look again.
  if ((data ?? []).length === 0) {
    const claimed = await supabase.rpc("claim_my_invites");
    if (!claimed.error && Number(claimed.data) > 0) ({ data, error } = await load());
  }
  const workspaces = (data ?? []) as Workspace[];
  if (workspaces.length === 0) redirect("/onboarding");
  const chosen = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const workspace = pickWorkspace(workspaces, chosen) as Workspace;
  return { supabase, user, workspace, workspaces };
});
