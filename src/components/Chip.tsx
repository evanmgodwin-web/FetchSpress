import type { CSSProperties, ReactNode } from "react";
import { STATUS_LABEL, type OrderStatus } from "@/lib/format";

/**
 * The one small label used everywhere in the app (decision 112): status words, warnings, categories, "You", "Archived".
 * One shape, one size, sentence case. Only the colour (tone) changes, and the tone says how much attention it needs:
 * neutral = plain information, good = fine, warn = coming up, bad = needs action, info = in progress, violet = on its way, muted = inactive.
 * Clickable filter chips are a different thing (the `.chip` buttons) and stay separate.
 */
export type ChipTone = "neutral" | "good" | "warn" | "bad" | "info" | "violet" | "muted";

export function Chip({ tone = "neutral", style, children }: { tone?: ChipTone; style?: CSSProperties; children: ReactNode }) {
  return <span className={`lbl lbl-${tone}`} style={style}>{children}</span>;
}

const STATUS_TONE: Record<OrderStatus, ChipTone> = { pending: "warn", in_production: "info", shipped: "violet", delivered: "good", canceled: "bad" };

/** An order's status as a chip, so the same status always looks the same. */
export function StatusChip({ status }: { status: OrderStatus }) {
  return <Chip tone={STATUS_TONE[status] ?? "neutral"}>{STATUS_LABEL[status]}</Chip>;
}
