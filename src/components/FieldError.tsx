/**
 * The one way to show a problem under a field when a screen builds its own form (decision 109): red, small, announced to screen
 * readers. Forms that save through ActionForm get this automatically from the server's field problems; use this component only
 * where the screen keeps its own state (New order) or renders on the server (sign-in, set-up).
 * Pair it with className="invalid" on the input.
 */
export function FieldError({ message }: { message?: string | null }) {
  return message ? <span className="ferr" role="alert">{message}</span> : null;
}
