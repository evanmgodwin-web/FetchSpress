/** Duplicating a product (decision 168): what the person chose to copy travels in the address as ?from=<product>&copy=name,image,... */
export const COPY_KEYS = ["name", "image", "categories", "msrp", "suppliers"] as const;
export type CopyKey = (typeof COPY_KEYS)[number];
export type CopyPicks = Record<CopyKey, boolean>;

/** Reads ?copy=; only known choices count, anything else is ignored. */
export function parseCopy(raw: string | undefined | null): CopyPicks {
  const set = new Set((raw ?? "").split(",").map((x) => x.trim()));
  return Object.fromEntries(COPY_KEYS.map((k) => [k, set.has(k)])) as CopyPicks;
}

export function copyHref(fromId: string, picks: CopyPicks): string {
  const chosen = COPY_KEYS.filter((k) => picks[k]);
  return `/catalogue/new?from=${fromId}&copy=${chosen.join(",")}`;
}
