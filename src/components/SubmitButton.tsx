"use client";

import { useFormStatus } from "react-dom";

/** A submit button that shows it is working and ignores a second click while the form is being sent. */
export function SubmitButton({ children, pendingLabel, className, disabled }: { children: React.ReactNode; pendingLabel: string; className?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={disabled || pending}>{pending ? pendingLabel : children}</button>;
}
