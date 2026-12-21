"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function back(kind: "error" | "notice", message: string): never {
  redirect(`/login?${kind}=${encodeURIComponent(message)}`);
}

/** What the log in / sign up form gets back when it does not leave the page (decision 179). A success redirects instead. */
export type AuthState = { error?: string; notice?: string; fields?: Record<string, string> } | null;

function credentials(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  return { email, password };
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const { email, password } = credentials(formData);
  const f: Record<string, string> = {};
  if (!email) f.in_email = "Enter your email address.";
  if (!password) f.in_password = "Enter your password.";
  if (Object.keys(f).length) return { fields: f };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // A person who has not confirmed their email gets told so; every other failure stays generic.
    if (error.code === "email_not_confirmed") return { error: "Please confirm your email first: open the link in the message we sent you, then sign in." };
    console.error("Sign-in failed", error.code, error.status, error.message);
    if (error.status === undefined || error.status === 0 || error.status >= 500 || error.code === "invalid_api_key" || error.code === "no_api_key") {
      return { error: "Sign-in is not working right now. If this keeps happening, check the Supabase address and key in Vercel." };
    }
    return { error: "Email or password is incorrect." };
  }
  await supabase.rpc("claim_my_invites"); // joins any workspace that invited this email (decision 74); a failure here must not block sign-in
  redirect("/");
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const { email, password } = credentials(formData);
  const f: Record<string, string> = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) f.up_email = "Enter a valid email address.";
  if (password.length < 8) f.up_password = "Use a password of at least 8 characters.";
  if (Object.keys(f).length) return { fields: f };
  const origin = await requestOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) {
    console.error("Sign-up failed", error.code, error.message);
    if (error.code === "over_email_send_rate_limit" || error.status === 429) return { error: "Too many sign-up emails were sent. Please wait a while and try again." };
    if (error.status === undefined || error.status === 0 || error.status >= 500 || error.code === "invalid_api_key" || error.code === "no_api_key") {
      return { error: "Sign-up is not working right now. If this keeps happening, check the Supabase address and key in Vercel." };
    }
    return { error: "We could not create that account. Check the details and try again." };
  }
  // With email confirmation turned on there is no session yet.
  if (!data.session) return { notice: "Check your email for a link to confirm your account, then sign in." };
  await supabase.rpc("claim_my_invites");
  redirect("/");
}

/** Only trust an Origin that is a plain http(s) origin; Supabase also checks its redirect allow-list. */
async function requestOrigin(): Promise<string> {
  try {
    const u = new URL((await headers()).get("origin") ?? "");
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : "";
  } catch {
    return "";
  }
}

/** Starts Google sign-in (decision 84). Google hands the person back to /auth/callback, which finishes the sign-in. */
export async function signInWithGoogle() {
  const origin = await requestOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback`, queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) {
    console.error("Google sign-in could not start", error?.code, error?.message);
    back("error", "Google sign-in is not available right now. Use your email and password, or try again later.");
  }
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
