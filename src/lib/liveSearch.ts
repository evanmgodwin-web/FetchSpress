/** Search used by the list screens (decision 88): every word typed must appear somewhere in the item's text, any case. */
export const searchText = (...parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(" ").toLowerCase();

export function matchesSearch(haystack: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => haystack.includes(w));
}

/** Attributes for a list item: its searchable text, and hidden from the first paint when it does not match the search in the address. */
export function searchAttrs(haystack: string, query: string): { "data-search": string; "data-hide"?: "" } {
  return matchesSearch(haystack, query) ? { "data-search": haystack } : { "data-search": haystack, "data-hide": "" };
}
