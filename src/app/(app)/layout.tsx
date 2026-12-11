import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { signOut } from "../login/actions";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, workspace } = await requireWorkspace();
  return (
    <>
      <header className="topbar">
        <span className="brand">FetchSpress</span>
        <nav aria-label="Primary">
          <Link href="/home">Home</Link>
          <Link href="/orders">Orders</Link>
          <Link href="/catalogue">Catalogue</Link>
          <Link href="/inventory">Inventory</Link>
          <Link href="/suppliers">Suppliers</Link>
          <Link href="/finances">Finances</Link>
        </nav>
        <span className="spacer" />
        <span className="who" title={user.email ?? ""}>
          {workspace.name}
        </span>
        <form action={signOut}>
          <button type="submit">Sign out</button>
        </form>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
