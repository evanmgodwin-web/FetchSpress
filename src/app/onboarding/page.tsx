import { redirect } from "next/navigation";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { createWorkspace } from "./actions";

const CURRENCIES = ["USD", "CAD", "EUR", "GBP", "AUD"];
const TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Shanghai",
  "Australia/Sydney",
  "UTC",
];

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!getSupabaseConfig()) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await supabase.from("workspaces").select("id").limit(1);
  if ((data ?? []).length > 0) redirect("/catalogue");

  return (
    <main className="auth">
      <div className="auth-card">
        <h1 className="brand">Set up your workspace</h1>
        <p className="muted">A workspace holds your products, orders and inventory. You can invite teammates later.</p>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <form action={createWorkspace} className="stack">
          <label>
            Business name
            <input name="name" maxLength={80} required placeholder="BitLounger" />
          </label>
          <label>
            Currency
            <select name="currency" defaultValue="USD">
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Time zone
            <select name="timezone" defaultValue="America/Chicago">
              {TIMEZONES.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="primary">
            Create workspace
          </button>
        </form>
      </div>
    </main>
  );
}
