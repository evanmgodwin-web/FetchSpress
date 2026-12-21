"use client";

import { useActionState, useState } from "react";
import { FieldError } from "@/components/FieldError";
import { SubmitButton } from "@/components/SubmitButton";
import { requestPasswordReset, signIn, signInWithGoogle, signUp } from "@/app/login/actions";

/**
 * The log in / sign up screen (decision 179), laid out like Vercel's: email first, then Google underneath, with the way
 * into the other flow at the bottom. "Continue with Email" moves to the password step without leaving the page; the email
 * stays on screen, with a Change link. Problems show in red under the field (decision 107), never as a toast.
 */
export function LoginForm({ configured, initialError, startForgot = false }: { configured: boolean; initialError?: string; startForgot?: boolean }) {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(startForgot ? "forgot" : "signin");
  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");
  const [emailErr, setEmailErr] = useState("");
  const [inState, inAction] = useActionState(signIn, null);
  const [upState, upAction] = useActionState(signUp, null);
  const [rsState, rsAction] = useActionState(requestPasswordReset, null);
  const signup = mode === "signup";
  const forgot = mode === "forgot";
  const state = forgot ? rsState : signup ? upState : inState;
  const fe = state?.fields ?? {};
  const error = state?.error ?? (step === "email" ? initialError : undefined);

  function switchMode(next: "signin" | "signup" | "forgot") {
    setMode(next); setStep("email"); setEmailErr("");
  }
  function onContinue(e: React.FormEvent) {
    e.preventDefault();
    const v = email.trim();
    if (!v) return setEmailErr("Enter your email address.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return setEmailErr("Enter a valid email address.");
    setEmailErr(""); setStep("password");
  }

  if (state?.notice) {
    return (
      <>
        <h2 className="auth-title">Check your email</h2>
        <p className="notice" role="status">{state.notice}</p>
        <p className="auth-foot"><button type="button" className="linkbtn" onClick={() => window.location.assign("/login")}>Back to log in</button></p>
      </>
    );
  }

  return (
    <>
      <h2 className="auth-title">{forgot ? "Reset your password" : signup ? "Create your FetchSpress account" : "Log in to FetchSpress"}</h2>
      {error && <p className="alert" role="alert">{error}</p>}
      {forgot ? (
        <form action={rsAction} noValidate className="stack">
          <p className="muted small" style={{ margin: 0, textAlign: "center" }}>Enter your email and we will send you a link to choose a new password.</p>
          <input name="email" type="email" autoComplete="email" autoFocus placeholder="Email address" aria-label="Email address"
            value={email} onChange={(e) => setEmail(e.target.value)} className={fe.rs_email ? "invalid" : undefined} />
          <FieldError message={fe.rs_email} />
          <SubmitButton className="primary" disabled={!configured} pendingLabel="Sending…">Send reset link</SubmitButton>
        </form>
      ) : step === "email" ? (
        <>
          <form onSubmit={onContinue} noValidate className="stack">
            <input name="email" type="email" autoComplete="email" autoFocus placeholder="Email address" aria-label="Email address"
              value={email} onChange={(e) => { setEmail(e.target.value); setEmailErr(""); }} className={emailErr ? "invalid" : undefined} />
            <FieldError message={emailErr} />
            <button type="submit" className="primary" disabled={!configured}>Continue with Email</button>
          </form>
          <div className="auth-sep" role="separator" />
          <form action={signInWithGoogle} className="stack">
            <button type="submit" className="googlebtn" disabled={!configured}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
              Continue with Google
            </button>
          </form>
        </>
      ) : (
        <form action={signup ? upAction : inAction} noValidate className="stack">
          <input type="hidden" name="email" value={email.trim()} />
          <div className="auth-who">
            <span className="auth-email">{email.trim()}</span>
            <button type="button" className="linkbtn" onClick={() => setStep("email")}>Change</button>
          </div>
          <FieldError message={fe.in_email ?? fe.up_email} />
          <input name="password" type="password" autoFocus placeholder={signup ? "Password (8+ characters)" : "Password"} aria-label="Password"
            autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 8 : undefined}
            className={fe.in_password || fe.up_password ? "invalid" : undefined} />
          <FieldError message={fe.in_password ?? fe.up_password} />
          {!signup && <div className="auth-forgot"><button type="button" className="linkbtn" onClick={() => switchMode("forgot")}>Forgot password?</button></div>}
          <SubmitButton className="primary" disabled={!configured} pendingLabel={signup ? "Creating account…" : "Signing in…"}>{signup ? "Create account" : "Sign in"}</SubmitButton>
        </form>
      )}
      <p className="auth-foot">
        {forgot ? "Remembered it? " : signup ? "Already have an account? " : "Don't have an account? "}
        <button type="button" className="linkbtn" onClick={() => switchMode(signup || forgot ? "signin" : "signup")}>{signup || forgot ? "Log in" : "Sign up"}</button>
      </p>
    </>
  );
}
