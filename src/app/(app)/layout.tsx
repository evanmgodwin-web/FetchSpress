import { AppNav } from "@/components/AppNav";
import { requireWorkspace } from "@/lib/workspace";
import { signOut } from "../login/actions";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, workspace } = await requireWorkspace();
  return (
    <>
      <AppNav />
      <div className="wrap">
        <header className="appbar">
          <div className="logo" aria-hidden="true">F</div>
          <div className="brand">
            <b>{workspace.name}</b>
            <span>{user.email}</span>
          </div>
          <form action={signOut}>
            <button type="submit">Sign out</button>
          </form>
        </header>
        <main className="page">{children}</main>
      </div>
    </>
  );
}
