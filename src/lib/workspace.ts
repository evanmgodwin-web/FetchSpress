import { redirect } from "next/navigation";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export type Workspace = { id: string; name: string; currency: string; timezone: string };

/** The signed-in user and their (first) workspace. Sends signed-out users to /login and new users to /onboarding. */
export async function requireWorkspace() {
  if (!getSupabaseConfig()) redirect("/login"); // the login page explains how to connect Supabase
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data, error } = await supabase.from("workspaces").select("id, name, currency, timezone").order("name").limit(1);
  if (error) throw new Error(`Could not load your workspace: ${error.message}`);
  const workspace = (data ?? [])[0] as Workspace | undefined;
  if (!workspace) redirect("/onboarding");
  return { supabase, user, workspace };
}
