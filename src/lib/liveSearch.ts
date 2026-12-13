/** Spaces and punctuation taken out, so "Game Boy" and "gameboy" (or "BL-CVR" and "blcvr") compare equal. */
export const squash = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Search used by the list screens (decisions 88, 106): every word typed must appear somewhere in the item's text, any case,
 * either as typed or with spaces and punctuation ignored on both sides ("gameboy" finds "Game Boy"). Small spelling slips are
 * caught by the whole-list search on the server, which follows this on-screen filter.
 */
export const searchText = (...parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(" ").toLowerCase();

export function matchesSearch(haystack: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const squashed = squash(haystack);
  return words.every((w) => haystack.includes(w) || (squash(w) !== "" && squashed.includes(squash(w))));
}

/** Attributes for a list item: its searchable text, and hidden from the first paint when it does not match the search in the address. */
export function searchAttrs(haystack: string, query: string): { "data-search": string; "data-hide"?: "" } {
  return matchesSearch(haystack, query) ? { "data-search": haystack } : { "data-search": haystack, "data-hide": "" };
}
