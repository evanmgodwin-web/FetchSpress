import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Email confirmation / password-reset links and Google sign-in land here with a one-time code.
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  // The person closed the Google window or declined: say so plainly instead of calling the link invalid.
  if (!code && searchParams.get("error")) {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent("Google sign-in was cancelled or did not finish. Try again, or use your email and password.")}`);
  }
  // Only the password-reset page may be asked for; any other value is ignored.
  const reset = searchParams.get("next") === "/reset-password";
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      await supabase.rpc("claim_my_invites"); // joins any workspace that invited this email (decision 74)
      return NextResponse.redirect(`${origin}${reset ? "/reset-password" : "/"}`);
    }
  }
  if (reset) return NextResponse.redirect(`${origin}/login?reset=1&error=${encodeURIComponent("That reset link no longer works. It can only be used once and expires after 60 minutes. Request a new one below.")}`);
  return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent("That link is invalid or has expired. Please sign in or try again.")}`);
}
