"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WORKSPACE_COOKIE } from "@/lib/workspace";
import { createClient } from "@/lib/supabase/server";

export async function createWorkspace(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const currency = String(formData.get("currency") ?? "USD");
  const timezone = String(formData.get("timezone") ?? "UTC");
  if (!name) redirect(`/onboarding?fields=${encodeURIComponent(JSON.stringify({ name: "Give your workspace a name." }))}`);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_workspace", { p_name: name, p_currency: currency, p_timezone: timezone });
  if (error) redirect(`/onboarding?error=${encodeURIComponent(error.message)}`);
  // The new workspace becomes the one the person is working in.
  if (typeof data === "string") (await cookies()).set(WORKSPACE_COOKIE, data, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/catalogue");
}
