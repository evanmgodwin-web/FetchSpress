"use client";

import type { ComponentProps } from "react";
import { limitDecimals } from "@/lib/costInput";

/**
 * The one input for a unit cost (decision 135): at most 2 decimals, enforced as the person types or pastes, so a third decimal
 * is simply not accepted. Works as a controlled or an uncontrolled input; everything else is passed through to the <input>.
 */
export function CostInput({ onChange, ...rest }: ComponentProps<"input">) {
  return (
    <input
      inputMode="decimal" autoComplete="off" {...rest}
      onChange={(e) => {
        const el = e.currentTarget;
        const before = el.value;
        const after = limitDecimals(before);
        if (after !== before) {
          const caret = el.selectionStart;
          el.value = after;
          if (caret !== null) { const p = Math.max(0, caret - (before.length - after.length)); el.setSelectionRange(p, p); }
        }
        onChange?.(e);
      }}
    />
  );
}
