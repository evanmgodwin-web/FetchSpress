// After a person matches one listing, which others probably sell the same product (decision 290). Nothing is linked until
// they say so; a doubtful one is offered unticked.
import { words, type Recommendation } from "@/lib/listingMatch";

type Item = { listing_id: string; variation: string; title: string; revenue: number | string };
export type Similar<T> = { listing: T; ticked: boolean; why: string };

export function similarListings<T extends Item>(source: T, others: T[], product: { id: string; name: string }, productNames: string[], suggest: (title: string, variation: string) => Recommendation | null): Similar<T>[] {
  const vocab = new Set(productNames.flatMap(words));
  const chosen = new Set(words(product.name));
  const titles = [source, ...others].map((l) => new Set(words(l.title)));
  const seen = new Map<string, number>();
  for (const t of titles) for (const w of t) seen.set(w, (seen.get(w) ?? 0) + 1);
  const weight = (list: string[]) => list.reduce((n, w) => n + Math.log(1 + titles.length / (seen.get(w) ?? 1)), 0);
  const mine = titles[0];

  const out: Similar<T>[] = [];
  others.forEach((l, i) => {
    const theirs = titles[i + 1];
    const shared = [...theirs].filter((w) => mine.has(w));
    const smaller = mine.size < theirs.size ? mine : theirs;
    const overlap = smaller.size ? weight(shared) / weight([...smaller]) : 0;
    const sameListing = l.listing_id === source.listing_id;
    const rec = suggest(l.title, l.variation);
    if (!sameListing && rec?.id !== product.id && overlap < 0.5) return;
    // A word that names some other product, and that the matched listing did not have, is a reason to doubt.
    const doubt = (rec !== null && rec.id !== product.id) || [...theirs].some((w) => vocab.has(w) && !chosen.has(w) && !mine.has(w));
    const sure = rec?.id === product.id && rec.band === "High";
    const ticked = !doubt && (sameListing ? sure : sure || overlap >= 0.5);
    const why = doubt ? "may be a different product" : sameListing ? "another option of this listing"
      : shared.length ? `shares ${shared.slice(0, 3).map((w) => `“${w}”`).join(", ")}` : "the title suggests the same product";
    out.push({ listing: l, ticked, why });
  });
  return out.sort((a, b) => Number(b.ticked) - Number(a.ticked) || Number(b.listing.revenue) - Number(a.listing.revenue)).slice(0, 25);
}
