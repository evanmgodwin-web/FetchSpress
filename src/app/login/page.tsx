import { getSupabaseConfigProblem } from "@/lib/supabase/config";
import { FieldError } from "@/components/FieldError";
import { readFields } from "@/lib/redirectDigest";
import { SubmitButton } from "@/components/SubmitButton";
import { signIn, signInWithGoogle, signUp } from "./actions";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; fields?: string }> }) {
  const { error, notice, fields: rawFields } = await searchParams;
  const fe = readFields(rawFields ?? null) ?? {};
  const ferr = (k: string) => <FieldError message={fe[k]} />;
  const inv = (k: string) => (fe[k] ? "invalid" : undefined);
  const problem = getSupabaseConfigProblem();
  const configured = problem === null;
  return (
    <main className="auth">
      <div className="auth-card">
        <h1 className="brand">FetchSpress</h1>
        <p className="muted">Catalogue, purchase orders and inventory.</p>
        {problem && (
          <p className="alert" role="alert">
            {problem}
          </p>
        )}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <form action={signInWithGoogle} className="stack">
          <button type="submit" className="googlebtn" disabled={!configured}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
            Continue with Google
          </button>
          <p className="muted small" style={{ margin: 0 }}>New or returning, Google works for both.</p>
        </form>
        <p className="muted small" style={{ textAlign: "center", margin: "12px 0" }}>or use your email</p>
        <form action={signIn} noValidate className="stack">
          <h2>Sign in</h2>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required className={inv("in_email")} />{ferr("in_email")}
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required className={inv("in_password")} />{ferr("in_password")}
          </label>
          <SubmitButton className="primary" disabled={!configured} pendingLabel="Signing in…">Sign in</SubmitButton>
        </form>
        <hr />
        <form action={signUp} noValidate className="stack">
          <h2>New here? Create an account</h2>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required className={inv("up_email")} />{ferr("up_email")}
          </label>
          <label>
            Password (8+ characters)
            <input name="password" type="password" autoComplete="new-password" minLength={8} required className={inv("up_password")} />{ferr("up_password")}
          </label>
          <button type="submit" disabled={!configured}>
            Create account
          </button>
        </form>
      </div>
    </main>
  );
}
