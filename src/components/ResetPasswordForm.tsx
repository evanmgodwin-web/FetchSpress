"use client";

import { useActionState } from "react";
import { FieldError } from "@/components/FieldError";
import { SubmitButton } from "@/components/SubmitButton";
import { updatePassword } from "@/app/login/actions";

/** The new-password form behind the reset link (decision 31): new password plus a confirm field, same 8+ character rule. */
export function ResetPasswordForm() {
  const [state, action] = useActionState(updatePassword, null);
  const fe = state?.fields ?? {};
  return (
    <>
      <h2 className="auth-title">Choose a new password</h2>
      {state?.error && <p className="alert" role="alert">{state.error}</p>}
      <form action={action} noValidate className="stack">
        <input name="password" type="password" autoComplete="new-password" autoFocus placeholder="New password (8+ characters)" aria-label="New password" className={fe.rp_password ? "invalid" : undefined} />
        <FieldError message={fe.rp_password} />
        <input name="confirm" type="password" autoComplete="new-password" placeholder="Confirm new password" aria-label="Confirm new password" className={fe.rp_confirm ? "invalid" : undefined} />
        <FieldError message={fe.rp_confirm} />
        <SubmitButton className="primary" pendingLabel="Saving…">Save new password</SubmitButton>
      </form>
    </>
  );
}
