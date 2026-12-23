import { StickyOffsets } from "@/components/StickyOffsets";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/AppNav";
import { UnsavedController } from "@/components/UnsavedGuard";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import { requireWorkspace } from "@/lib/workspace";
import { signOut } from "../login/actions";
import { timedPage } from "@/lib/timingPage";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, workspace, workspaces } = await requireWorkspace();
  // An invitation that arrived while the person was already signed in (and already in another workspace) is applied here.
  // Accepted invitations are removed, so this only redirects once; the new workspace then appears in the switcher.
  // Both lookups are independent, so they run together instead of one after the other.
  const [joined, roles] = await Promise.all([
    supabase.rpc("claim_my_invites"),
    supabase.from("workspace_members").select("workspace_id, role").eq("user_id", user.id),
  ]);
  if (!joined.error && Number(joined.data) > 0) redirect("/home");
  const roleOf = new Map(((roles.data ?? []) as { workspace_id: string; role: string }[]).map((r): [string, string] => [r.workspace_id, r.role]));
  const items = workspaces.map((w) => ({ id: w.id, name: w.name, role: roleOf.get(w.id) ?? null }));
  return (
    <>
      <AppNav />
      <StickyOffsets />
      <UnsavedController />
      <div className="wrap">
        <header className="appbar">
          <div className="logo" aria-hidden="true">{(workspace.name.trim()[0] ?? "W").toUpperCase()}</div>
          <WorkspaceSwitcher current={items.find((w) => w.id === workspace.id) ?? { id: workspace.id, name: workspace.name, role: null }} items={items} email={user.email} />
          <form action={signOut}>
            <button type="submit">Sign out</button>
          </form>
        </header>
        <main className="page">{children}</main>
      </div>
    </>
  );
}

export default timedPage("app layout", AppLayout);
