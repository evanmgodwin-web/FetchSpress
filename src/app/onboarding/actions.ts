"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function createWorkspace(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const currency = String(formData.get("currency") ?? "USD");
  const timezone = String(formData.get("timezone") ?? "UTC");
  if (!name) redirect(`/onboarding?error=${encodeURIComponent("Give your workspace a name.")}`);

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_workspace", { p_name: name, p_currency: currency, p_timezone: timezone });
  if (error) redirect(`/onboarding?error=${encodeURIComponent(error.message)}`);
  redirect("/catalogue");
}
