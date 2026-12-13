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
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      await supabase.rpc("claim_my_invites"); // joins any workspace that invited this email (decision 74)
      return NextResponse.redirect(`${origin}/`);
    }
  }
  return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent("That link is invalid or has expired. Please sign in or try again.")}`);
}
