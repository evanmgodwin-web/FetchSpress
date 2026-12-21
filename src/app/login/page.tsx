import { getSupabaseConfigProblem } from "@/lib/supabase/config";
import { LoginForm } from "@/components/LoginForm";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; reset?: string }> }) {
  const { error, notice, reset } = await searchParams;
  const problem = getSupabaseConfigProblem();
  return (
    <main className="auth">
      <div className="auth-card">
        <h1 className="brand">FetchSpress</h1>
        {problem && <p className="alert" role="alert">{problem}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <LoginForm configured={problem === null} initialError={error} startForgot={reset === "1"} />
      </div>
    </main>
  );
}
