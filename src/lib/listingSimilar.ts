// After a person matches one listing, which others probably sell the same product (decision 290). Nothing is linked until
// they say so; a doubtful one is offered unticked.
import { words, type Recommendation } from "@/lib/listingMatch";

type Item = { listing_id: string; variation: string; title: string; revenue: number | string };
export type Similar<T> = { listing: T; ticked: boolean; why: string };

/** How many are in a set ("Set of 5", "3x"), or 0. A set can be the same product sold several at once, so a person decides. */
const setSize = (title: string) => Number(/\bset of (\d+)|\b(\d+)x\b|\b(\d+)[- ]pack\b/i.exec(title)?.slice(1).find(Boolean) ?? 0);
const numbers = (list: Set<string>) => [...list].filter((w) => /\d/.test(w)).sort().join(" ");

export function similarListings<T extends Item>(source: T, others: T[], product: { id: string; name: string }, productNames: string[], suggest: (title: string, variation: string) => Recommendation | null): Similar<T>[] {
  const vocab = new Set(productNames.flatMap(words));
  const chosen = new Set(words(product.name));
  const titles = [source, ...others].map((l) => new Set(words(l.title)));
  const seen = new Map<string, number>();
  for (const t of titles) for (const w of t) seen.set(w, (seen.get(w) ?? 0) + 1);
  // Shops repeat the same search wording on most titles, so a word on many of them says nothing about the product.
  const common = (w: string) => titles.length >= 8 && seen.get(w)! > titles.length * 0.3;
  const weight = (list: string[]) => list.reduce((n, w) => n + Math.log(1 + titles.length / (seen.get(w) ?? 1)), 0);
  const telling = (t: Set<string>) => new Set([...t].filter((w) => !common(w)));
  const mine = telling(titles[0]);

  const out: Similar<T>[] = [];
  others.forEach((l, i) => {
    const theirs = telling(titles[i + 1]);
    const shared = [...theirs].filter((w) => mine.has(w));
    // Shared weight against everything either title says: words only one of them has count against the pair.
    const overlap = shared.length ? weight(shared) / weight([...new Set([...mine, ...theirs])]) : 0;
    const sameListing = l.listing_id === source.listing_id;
    const rec = suggest(l.title, l.variation);
    const sure = rec?.id === product.id && rec.band === "High";
    if (!sameListing && overlap < 0.35 && !(sure && overlap >= 0.2)) return;
    // A word that names some other product, and that the matched listing did not have, is a reason to doubt.
    // Also doubtful: a word of the product's name that the matched listing had and this one lacks ("Advance").
    const missing = [...chosen].some((w) => titles[0].has(w) && !titles[i + 1].has(w));
    const other = missing || (rec !== null && rec.id !== product.id) || [...titles[i + 1]].some((w) => vocab.has(w) && !chosen.has(w) && !titles[0].has(w));
    const set = setSize(l.title) !== setSize(source.title);
    const model = numbers(theirs) !== numbers(mine);
    const doubt = other || set || model;
    const ticked = !doubt && (sameListing ? sure : overlap >= 0.6 || (sure && overlap >= 0.45));
    const why = set ? "a different set size, so check pieces per sale" : model ? "the numbers in the title differ" : other ? "may be a different product"
      : sameListing ? "another option of this listing" : shared.length ? `shares ${shared.slice(0, 3).map((w) => `“${w}”`).join(", ")}` : "the title suggests the same product";
    out.push({ listing: l, ticked, why });
  });
  return out.sort((a, b) => Number(b.ticked) - Number(a.ticked) || Number(b.listing.revenue) - Number(a.listing.revenue)).slice(0, 12);
}
