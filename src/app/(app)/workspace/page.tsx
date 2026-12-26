import { FeatureSwitch } from "@/components/FeatureSwitch";
import { LookToggle } from "@/components/LookToggle";
import { headers } from "next/headers";
import { Chip } from "@/components/Chip";
import { ToastFromUrl } from "@/components/ToastFromUrl";
import { ActionForm } from "@/components/ActionForm";
import { DisconnectShopifyButton, ShopifyConnectForm } from "@/components/ShopifyConnect";
import { fmtDate } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";
import { FEATURES, featureOn, type FeatureKey } from "@/lib/features";
import { ShopifySales } from "@/components/ShopifySync";

export const dynamic = "force-dynamic";
// The Shopify sales import runs in server actions called from this page.
export const maxDuration = 60;

type Member = { user_id: string; email: string; role: "owner" | "member"; joined_at: string };
type Invite = { id: string; email: string; role: "owner" | "member"; expires_at: string };

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const { supabase, user, workspace } = await requireWorkspace();

  const rosterRes = await supabase.rpc("workspace_roster", { p_workspace_id: workspace.id });
  const members = (rosterRes.error ? [] : (rosterRes.data ?? [])) as Member[];
  const me = members.find((m) => m.user_id === user.id);
  const isOwner = me?.role === "owner";
  const invitesRes = isOwner ? await supabase.from("workspace_invites").select("id, email, role, expires_at").eq("workspace_id", workspace.id).order("created_at") : null;
  const invites = (invitesRes && !invitesRes.error ? (invitesRes.data ?? []) : []) as Invite[];
  const owners = members.filter((m) => m.role === "owner").length;
  // Who is connected is visible to every member; the access token is never readable by the browser (decision 148).
  const shopifyRes = await supabase.from("shopify_connections").select("shop_domain, connected_at, scopes").eq("workspace_id", workspace.id).maybeSingle();
  const shopify = (shopifyRes.error ? null : shopifyRes.data) as { shop_domain: string; connected_at: string; scopes: string } | null;
  const salesOn = isOwner ? await featureOn("shopify_sales") : false;
  const synced = salesOn && shopify ? await supabase.from("shopify_sync").select("shop_domain, sales_synced_at").eq("workspace_id", workspace.id).maybeSingle() : null;
  const syncRow = synced?.data as { shop_domain: string; sales_synced_at: string | null } | null | undefined;

  // Only a platform admin gets any rows here (decision 292), so no one else sees the section.
  const switchRes = await supabase.rpc("feature_switches", { p_workspace_id: workspace.id });
  const switches = ((switchRes.error ? [] : (switchRes.data ?? [])) as { key: string; on_here: boolean; on_for_all: boolean }[]).filter((s) => s.key in FEATURES);

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const loginUrl = `${h.get("x-forwarded-proto") ?? "https"}://${host}/login`;
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [workspace.timezone];

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Workspace</h1>
          <p className="muted">{workspace.name}</p>
        </div>
      </div>
      <ToastFromUrl ok={ok} error={error} />

      <div className="cols">
        <div className="stack">
          <section className="card">
            <header><h3>Settings</h3></header>
            <ActionForm name="workspace.saveWorkspace" success="Workspace settings saved" guard>
              <div className="grid3">
                <label className="field"><span>Name</span><input name="name" defaultValue={workspace.name} disabled={!isOwner} required /></label>
                <label className="field"><span>Time zone</span><input name="timezone" list="zones" defaultValue={workspace.timezone} disabled={!isOwner} required /></label>
                <label className="field"><span>Currency</span><input value={workspace.currency} disabled readOnly /></label>
              </div>
              <datalist id="zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
              {isOwner ? <button type="submit" className="primary" style={{ marginTop: 12 }}>Save settings</button> : <div className="note">Only Owners can change workspace settings. You are a Member.</div>}
              <p className="muted small">Currency is locked after creation in Phase 1. The time zone decides what &ldquo;today&rdquo; means for due dates and cycle times.</p>
            </ActionForm>
          </section>

          {switches.length > 0 && (
            <section className="card">
              <header><h3>Feature switches</h3><span className="muted small">Only you can see this</span></header>
              <ul className="doclist">
                {switches.map((s) => (
                  <li key={s.key} style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                    <span className="dname">
                      <b>{FEATURES[s.key as FeatureKey].name}</b>
                      <span className="small muted" style={{ display: "block" }}>{FEATURES[s.key as FeatureKey].about}</span>
                    </span>
                    <span className="row" style={{ gap: 20, flexWrap: "wrap" }}>
                      <FeatureSwitch featureKey={s.key} scope="workspace" label="My workspace" on={s.on_here} />
                      <FeatureSwitch featureKey={s.key} scope="all" label="Everyone" on={s.on_for_all} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="muted small">A workspace has a feature when either switch is on. Turning it off hides it; anything already saved is kept.</p>
            </section>
          )}

          <section className="card">
            <header><h3>Appearance</h3></header>
            <LookToggle />
          </section>

          <section className="card">
            <header><h3>Members</h3><span className="muted small">{members.length} {members.length === 1 ? "person" : "people"}</span></header>
            <ul className="doclist">
              {members.map((m) => (
                <li key={m.user_id} style={{ alignItems: "flex-start" }}>
                  <span className="dname">
                    <b>{m.email}</b>{m.user_id === user.id && <Chip style={{ marginLeft: 8 }}>You</Chip>}
                    <span className="small muted" style={{ display: "block" }}>{m.role === "owner" ? "Owner" : "Member"} · joined {fmtDate(new Date(m.joined_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))}</span>
                  </span>
                  {isOwner && (
                    <span className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <ActionForm name="workspace.changeRole" success="Role changed" className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <select name="role" defaultValue={m.role} aria-label={`Role for ${m.email}`}>
                          <option value="member">Member</option>
                          <option value="owner">Owner</option>
                        </select>
                        <button type="submit">Save</button>
                      </ActionForm>
                      {m.user_id !== user.id && (
                        <details className="rmconfirm">
                          <summary className="linkbtn">Remove</summary>
                          <ActionForm name="workspace.removeMember" success="Member removed">
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <p className="small" style={{ margin: "6px 0" }}>Remove {m.email}? They lose access right away.</p>
                            <button type="submit" className="primary">Yes, remove</button>
                          </ActionForm>
                        </details>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {isOwner && owners === 1 && <p className="muted small" style={{ marginBottom: 0 }}>The only Owner cannot be demoted or removed. Make someone else an Owner first.</p>}
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <header><h3>Shopify</h3>{shopify && <Chip tone="good">Connected</Chip>}</header>
            {shopify ? (
              <>
                <p style={{ marginTop: 0 }}><b>{shopify.shop_domain}</b><span className="small muted" style={{ display: "block" }}>Connected {fmtDate(new Date(shopify.connected_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))} · read-only access to products{shopify.scopes.split(",").includes("read_orders") ? " and orders" : ""}</span></p>
                {isOwner ? (
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <ActionForm name="workspace.checkShopify"><button type="submit">Check connection</button></ActionForm>
                    <DisconnectShopifyButton shop={shopify.shop_domain} />
                  </div>
                ) : <p className="muted small" style={{ marginBottom: 0 }}>Only an Owner can check or change the connection.</p>}
                {salesOn && synced && !synced.error && <ShopifySales shop={shopify.shop_domain} allowed={shopify.scopes.split(",").includes("read_orders")} imported={syncRow?.shop_domain === shopify.shop_domain && !!syncRow.sales_synced_at} />}
              </>
            ) : isOwner ? (
              <>
                <p className="muted" style={{ marginTop: 0 }}>Connect your Shopify store so products can be brought in without a CSV. FetchSpress only gets permission to read products. It never changes anything in Shopify.</p>
                {salesOn && <p className="muted small">Sales import appears here once your store is connected.</p>}
                <ShopifyConnectForm />
              </>
            ) : <p className="muted" style={{ margin: 0 }}>Not connected. An Owner can connect a Shopify store here.</p>}
          </section>
          {isOwner ? (
            <>
              <section className="card">
                <header><h3>Invite someone</h3></header>
                <ActionForm name="workspace.inviteMember" success="Invite created" reset guard className="stack" style={{ gap: 10 }}>
                  <label className="field"><span>Email address</span><input name="email" type="email" inputMode="email" autoComplete="off" placeholder="name@company.com" required /></label>
                  <label className="field"><span>Role</span>
                    <select name="role" defaultValue="member"><option value="member">Member: manages catalogue and orders</option><option value="owner">Owner: also manages people and settings</option></select>
                  </label>
                  <button type="submit" className="primary">Save invite</button>
                </ActionForm>
                <p className="muted small">No email is sent. Ask them to create an account at <span className="mono">{loginUrl}</span> using that exact email address; after they confirm it and sign in, they join this workspace. Invites last 14 days.</p>
              </section>

              <section className="card">
                <header><h3>Pending invites</h3></header>
                {invites.length === 0 ? <p className="muted" style={{ margin: 0 }}>No pending invites.</p> : (
                  <ul className="doclist">
                    {invites.map((i) => (
                      <li key={i.id}>
                        <span className="dname"><b>{i.email}</b><span className="small muted" style={{ display: "block" }}>{i.role === "owner" ? "Owner" : "Member"} · expires {fmtDate(new Date(i.expires_at).toLocaleDateString("en-CA", { timeZone: workspace.timezone }))}</span></span>
                        <ActionForm name="workspace.cancelInvite" success="Invite cancelled"><input type="hidden" name="invite_id" value={i.id} /><button type="submit" className="linkbtn">Cancel</button></ActionForm>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : (
            <section className="card"><header><h3>People</h3></header><p className="muted" style={{ margin: 0 }}>Owners invite people and manage roles. Ask an Owner if someone needs access.</p></section>
          )}
        </div>
      </div>
    </>
  );
}
