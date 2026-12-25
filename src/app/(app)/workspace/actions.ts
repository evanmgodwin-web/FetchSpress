"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE } from "@/lib/format";
import { Check, failFields, failTo, friendlyDbError, text } from "@/lib/forms";
import { requireWorkspace } from "@/lib/workspace";
import { accessTokenFor } from "@/lib/shopifyToken";
import { shopifyOverview } from "@/lib/shopifyAuth";

const HERE = "/workspace";
const done = (note: string): never => failTo(HERE, note, "ok");

/** Messages written by our own database functions are safe to show; anything else goes through the generic handler. */
const OWN_MESSAGES = [
  "only an owner can invite people", "enter a valid email address", "that person is already a member",
  "too many pending invites; cancel some first", "a workspace must keep at least one owner",
];
function explain(error: { code?: string; message: string }, what: string): string {
  if (OWN_MESSAGES.includes(error.message)) return error.message.charAt(0).toUpperCase() + error.message.slice(1) + ".";
  return friendlyDbError(error, what);
}

export async function saveWorkspace(formData: FormData): Promise<void> {
  const name = text(formData, "name");
  const timezone = text(formData, "timezone");
  const c = new Check();
  if (!name) c.add("name", "Give the workspace a name.");
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); } catch { c.add("timezone", "Choose a time zone from the list, for example America/Chicago."); }
  c.failIfAny(HERE);
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.from("workspaces").update({ name, timezone }).eq("id", workspace.id).select("id");
  if (error) return failTo(HERE, explain(error, "The settings"));
  if (!data || data.length === 0) return failTo(HERE, "Only an Owner can change workspace settings.");
  revalidatePath("/", "layout");
  return done("Settings saved.");
}

export async function inviteMember(formData: FormData): Promise<void> {
  const email = text(formData, "email");
  const role = text(formData, "role") === "owner" ? "owner" : "member";
  if (!email) failFields(HERE, { email: "Enter the person's email address." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) failFields(HERE, { email: "Enter a valid email address." });
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc("invite_member", { p_workspace_id: workspace.id, p_email: email, p_role: role });
  if (error) return failTo(HERE, error.code === "42501" ? "Only an Owner can invite people." : explain(error, "The invite"));
  revalidatePath(HERE);
  return done(`Invite saved for ${email.toLowerCase()}. Ask them to create an account with that exact email address.`);
}

export async function cancelInvite(formData: FormData): Promise<void> {
  const id = text(formData, "invite_id");
  if (!UUID_RE.test(id)) return failTo(HERE, "That invite could not be found.");
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.rpc("cancel_invite", { p_invite_id: id });
  if (error) return failTo(HERE, explain(error, "The invite"));
  revalidatePath(HERE);
  return done("Invite canceled.");
}

export async function changeRole(formData: FormData): Promise<void> {
  const userId = text(formData, "user_id");
  const role = text(formData, "role") === "owner" ? "owner" : "member";
  if (!UUID_RE.test(userId)) return failTo(HERE, "That person could not be found.");
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.from("workspace_members").update({ role }).eq("workspace_id", workspace.id).eq("user_id", userId).select("user_id");
  if (error) return failTo(HERE, error.code === "23514" ? "A workspace must keep at least one Owner." : explain(error, "The role"));
  if (!data || data.length === 0) return failTo(HERE, "Only an Owner can change roles.");
  revalidatePath(HERE);
  return done("Role updated.");
}

export async function removeMember(formData: FormData): Promise<void> {
  const userId = text(formData, "user_id");
  if (!UUID_RE.test(userId)) return failTo(HERE, "That person could not be found.");
  const { supabase, user, workspace } = await requireWorkspace();
  if (userId === user.id) return failTo(HERE, "You cannot remove yourself. Ask another Owner to do it.");
  const { data, error } = await supabase.from("workspace_members").delete().eq("workspace_id", workspace.id).eq("user_id", userId).select("user_id");
  if (error) return failTo(HERE, error.code === "23514" ? "A workspace must keep at least one Owner." : explain(error, "The member"));
  if (!data || data.length === 0) return failTo(HERE, "Only an Owner can remove people.");
  revalidatePath(HERE);
  return done("Member removed. Their access ended right away; the orders and files they created stay.");
}

/** Asks the connected Shopify store for its name and product count, to prove the connection works (decision 148). */
export async function checkShopify(): Promise<void> {
  const { supabase, workspace } = await requireWorkspace();
  const conn = await supabase.from("shopify_connections").select("shop_domain").eq("workspace_id", workspace.id).maybeSingle();
  const shop = (conn.data as { shop_domain?: string } | null)?.shop_domain;
  if (!shop) return failTo(HERE, "Shopify is not connected.");
  // done() and failTo() redirect by throwing, so they must stay outside the try (otherwise the catch swallows the redirect).
  let message: string;
  try {
    const token = await accessTokenFor(supabase, workspace.id, shop);
    const o = await shopifyOverview(shop, token);
    message = `Connection works: ${o.name} has ${o.products} product${o.products === 1 ? "" : "s"}.`;
  } catch (e) {
    return failTo(HERE, e instanceof Error ? e.message : "The connection could not be checked.");
  }
  return done(message);
}

export async function disconnectShopify(): Promise<void> {
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc("shopify_disconnect", { p_workspace_id: workspace.id });
  if (error) return failTo(HERE, error.code === "42501" ? "Only an Owner can disconnect Shopify." : explain(error, "The disconnect"));
  revalidatePath(HERE);
  return done("Shopify disconnected.");
}

/** Turns a feature on or off for this workspace or for everyone (decision 292). The database checks for a platform admin. */
export async function setFeature(formData: FormData): Promise<void> {
  const key = text(formData, "key");
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc("set_feature", { p_workspace_id: workspace.id, p_key: key, p_everyone: text(formData, "scope") === "all", p_on: text(formData, "on") === "1" });
  if (error) return failTo(HERE, explain(error, "The feature switch"));
  revalidatePath("/", "layout");
  return done("Saved.");
}
