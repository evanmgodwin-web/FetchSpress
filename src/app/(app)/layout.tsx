import { AppNav } from "@/components/AppNav";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import { requireWorkspace } from "@/lib/workspace";
import { signOut } from "../login/actions";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, workspace, workspaces } = await requireWorkspace();
  const roles = await supabase.from("workspace_members").select("workspace_id, role").eq("user_id", user.id);
  const roleOf = new Map(((roles.data ?? []) as { workspace_id: string; role: string }[]).map((r): [string, string] => [r.workspace_id, r.role]));
  const items = workspaces.map((w) => ({ id: w.id, name: w.name, role: roleOf.get(w.id) ?? null }));
  return (
    <>
      <AppNav />
      <div className="wrap">
        <header className="appbar">
          <div className="logo" aria-hidden="true">F</div>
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
