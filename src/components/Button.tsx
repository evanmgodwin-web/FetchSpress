import Link from "next/link";
import type { MouseEventHandler, ReactNode, Ref } from "react";

/**
 * The one button (decision 222; Design System, "Button hierarchy"). Everything that looks like a button is this component, in one of three variants:
 *  - `secondary` (the default): green stroke, white fill, green text.
 *  - `primary`: filled green, the page's own top-level action.
 *  - `action`: filled brown, the main action on each record of a list.
 * Any variant can have a trailing icon (`icon`, for example `<ArrowUpRight />` for a link that opens in a new tab) and a disabled version
 * (greyed out, not clickable, and `tip` says why). It renders a link when `href` is given, otherwise a real button.
 * Server-safe: no state.
 */
export type ButtonVariant = "secondary" | "primary" | "action";

type Props = {
  variant?: ButtonVariant;
  size?: "md" | "sm";
  /** Trailing icon, after the label. */
  icon?: ReactNode;
  href?: string;
  /** Opens the link in a new tab. */
  external?: boolean;
  disabled?: boolean;
  /** The hover note, most useful on a disabled button ("Add a tracking URL on the order page"). */
  tip?: string;
  type?: "button" | "submit";
  onClick?: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  className?: string;
  "aria-label"?: string;
  children: ReactNode;
};

export function ArrowUpRight() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg>;
}

export function Button({ variant = "secondary", size = "md", icon, href, external, disabled, tip, type = "button", onClick, buttonRef, className, children, ...rest }: Props) {
  const cls = ["btn", variant === "secondary" ? "" : variant, size === "sm" ? "sm" : "", className ?? ""].filter(Boolean).join(" ");
  const label = <>{children}{icon}</>;
  const aria = rest["aria-label"];
  if (href && disabled) {
    return <span className={cls} role="link" aria-disabled="true" tabIndex={0} data-tip={tip} aria-label={aria}>{label}</span>;
  }
  if (href) {
    return external
      ? <a className={cls} href={href} target="_blank" rel="noopener noreferrer" data-tip={tip} aria-label={aria}>{label}</a>
      : <Link className={cls} href={href} data-tip={tip} aria-label={aria}>{label}</Link>;
  }
  return <button ref={buttonRef} type={type} className={cls} disabled={disabled} onClick={onClick} data-tip={tip} aria-label={aria}>{label}</button>;
}
