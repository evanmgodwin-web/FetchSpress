import { redirect } from "next/navigation";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";

// Opened from the link in the reset email, which signs the person in for this one step (decision 31).
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  if (!getSupabaseConfig()) redirect("/login");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?reset=1&error=" + encodeURIComponent("That reset link no longer works. Request a new one below."));
  return (
    <main className="auth">
      <div className="auth-card">
        <h1 className="brand">FetchSpress</h1>
        <ResetPasswordForm />
      </div>
    </main>
  );
}
