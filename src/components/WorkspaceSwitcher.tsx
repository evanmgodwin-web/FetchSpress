import Link from "next/link";
import { switchWorkspace } from "@/app/(app)/workspace/switch-actions";

type Item = { id: string; name: string; role: string | null };

/** The workspace name in the app bar. It opens a list of the person's workspaces (and a way to add another). */
export function WorkspaceSwitcher({ current, items, email }: { current: Item; items: Item[]; email: string | undefined }) {
  return (
    <details className="wsswitch">
      <summary aria-label={`Workspace: ${current.name}. Switch workspace`}>
        <span className="brand">
          <b>{current.name}</b>
          <span>{email}</span>
        </span>
        <span className="wscaret" aria-hidden="true">▾</span>
      </summary>
      <div className="wsmenu" role="menu">
        {items.map((w) => (
          <form key={w.id} action={switchWorkspace}>
            <input type="hidden" name="workspace_id" value={w.id} />
            <button type="submit" role="menuitem" aria-current={w.id === current.id ? "true" : undefined} disabled={w.id === current.id}>
              <span>{w.name}</span>
              <small>{w.role === "owner" ? "Owner" : w.role === "member" ? "Member" : ""}{w.id === current.id ? " · current" : ""}</small>
            </button>
          </form>
        ))}
        <Link href="/onboarding?new=1" role="menuitem" className="wsnew">+ New workspace</Link>
      </div>
    </details>
  );
}
