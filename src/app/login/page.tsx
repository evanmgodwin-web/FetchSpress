import { Wordmark } from "@/components/Logo";
import { LoginScene, PeekingDog } from "@/components/LoginScene";
import { getSupabaseConfigProblem } from "@/lib/supabase/config";
import { LoginForm } from "@/components/LoginForm";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { error, notice } = await searchParams;
  const problem = getSupabaseConfigProblem();
  return (
    <main className="auth">
      <LoginScene />
      <div className="authstack">
        <PeekingDog />
      <div className="auth-card">
        <h1 className="brand"><Wordmark mark={false} /></h1>
        <p className="auth-tag">Know what you ordered, what it cost and when it lands.</p>
        {problem && <p className="alert" role="alert">{problem}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <LoginForm configured={problem === null} initialError={error} />
      </div>
      </div>
    </main>
  );
}
