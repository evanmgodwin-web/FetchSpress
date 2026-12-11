import { getSupabaseConfig } from "@/lib/supabase/config";
import { signIn, signUp } from "./actions";

// Depends on the signed-in user and on runtime environment variables, so never prerender at build time.
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { error, notice } = await searchParams;
  const configured = getSupabaseConfig() !== null;
  return (
    <main className="auth">
      <div className="auth-card">
        <h1 className="brand">FetchSpress</h1>
        <p className="muted">Catalogue, purchase orders and inventory.</p>
        {!configured && (
          <p className="alert" role="alert">
            Supabase is not connected yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in the Vercel project settings, then redeploy.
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
        <form action={signIn} className="stack">
          <h2>Sign in</h2>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit" className="primary" disabled={!configured}>
            Sign in
          </button>
        </form>
        <hr />
        <form action={signUp} className="stack">
          <h2>New here? Create an account</h2>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password (8+ characters)
            <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <button type="submit" disabled={!configured}>
            Create account
          </button>
        </form>
      </div>
    </main>
  );
}
