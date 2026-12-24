// Recommends which product a channel listing sells when its SKU matches none (decisions 284, 285): a fuzzy comparison of the
// listing title with product names, with a confidence out of 100. Listing titles are written for search, so a
// recommendation never counts until a person accepts it. Exact SKU matches are linked by the database, not here.

export type MatchProduct = { id: string; name: string; sku: string; extra: string };
export type Band = "High" | "Medium" | "Low";
export type Recommendation = { id: string; confidence: number; band: Band };

const FILLER = new Set("a an and the of for to in on with your our by or from gift gifts present custom handmade new best cute idea ideas him her them boyfriend girlfriend dad mom men women kids lover birthday christmas holiday shop set".split(" "));
/** Below this nothing is recommended: the two share too little to be an educated guess. */
const FLOOR = 0.15;

export const band = (confidence: number): Band => (confidence >= 75 ? "High" : confidence >= 45 ? "Medium" : "Low");

/** Words in order, without filler or plural endings. Single digits stay: "2" and "3" tell models apart. */
export function words(text: string): string[] {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => (w.length > 1 || /\d/.test(w)) && !FILLER.has(w)).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

/** True when one typed letter is added, missing, changed, or two neighbours are swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** How alike two words are: 1 the same, less for a typo or a longer form ("organizer", "organiser"; "adv", "advance"). */
function alike(a: string, b: string): number {
  if (a === b) return 1;
  if (/\d/.test(a) || /\d/.test(b)) return 0;
  if (a.length >= 4 && b.length >= 4 && oneSlip(a, b)) return 0.85;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= 3 && long.startsWith(short) && short.length / long.length >= 0.4 ? 0.7 : 0;
}

/** For each word of a product name, how well the listing covers it, including "Gameboy" for "Game Boy" and "GBA" for "Game Boy Advance". */
function cover(name: string[], listing: string[]): number[] {
  const got = name.map((w) => listing.reduce((best, l) => Math.max(best, alike(w, l)), 0));
  const have = new Set(listing);
  const mark = (from: number, to: number, score: number) => { for (let i = from; i < to; i++) got[i] = Math.max(got[i], score); };
  for (let i = 0; i < name.length; i++) {
    for (let j = i + 2; j <= Math.min(name.length, i + 4); j++) {
      const part = name.slice(i, j);
      if (have.has(part.join(""))) mark(i, j, 1);
      if (j - i >= 3 && have.has(part.map((w) => w[0]).join(""))) mark(i, j, 0.9);
    }
    // The other way round: the product says "Gameboy", the listing says "Game Boy".
    for (let k = 0; k + 1 < listing.length; k++) if (listing[k] + listing[k + 1] === name[i]) mark(i, i + 1, 1);
  }
  return got;
}

/** A matcher over one catalogue: rare words (a model name) count for more than words most products share. */
export function matcher(products: MatchProduct[]) {
  const parsed = products.map((p) => ({ id: p.id, name: [...new Set(words(p.name))], extra: words(p.extra) }));
  const seen = new Map<string, number>();
  for (const p of parsed) for (const w of p.name) seen.set(w, (seen.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(1 + products.length / (seen.get(w) ?? 1));

  return (title: string, variation: string): Recommendation | null => {
    // Only the chosen values count: the option's own name ("Color: Clear") would otherwise match a product with "Color" in it.
    const values = variation.split(",").map((v) => v.slice(v.indexOf(":") + 1)).join(" ");
    const listing = words(`${title} ${values}`);
    const scored = parsed.map((p) => {
      const got = cover(p.name, listing);
      const total = p.name.reduce((n, w) => n + weight(w), 0);
      const share = total ? p.name.reduce((n, w, i) => n + weight(w) * got[i], 0) / total : 0;
      // Words in the listing that name some other product count against this one.
      const elsewhere = listing.filter((l) => seen.has(l) && !p.name.includes(l));
      const against = listing.length ? Math.min(0.2, (elsewhere.length / listing.length) * 0.4) : 0;
      const bonus = p.extra.some((w) => listing.includes(w) && !p.name.includes(w)) ? 0.05 : 0;
      return { id: p.id, score: Math.max(0, Math.min(1, share + bonus - against)) };
    }).sort((a, b) => b.score - a.score);

    const [first, second] = scored;
    if (!first || first.score < FLOOR) return null;
    // Less sure when another product fits nearly as well. Never 100: only a person or a SKU is certain.
    const lead = Math.min(1, (first.score - (second?.score ?? 0)) / 0.25);
    const confidence = Math.min(95, Math.round(first.score * (0.7 + 0.3 * lead) * 100));
    return { id: first.id, confidence, band: band(confidence) };
  };
}

/** The one active product with this SKU, capitals and spaces aside (the same rule the database applies on saving). */
export function skuMatch(sku: string, products: { id: string; sku: string; archived: boolean }[]): string | null {
  const key = (v: string) => v.replace(/\s/g, "").toLowerCase();
  if (!key(sku)) return null;
  const hit = products.filter((p) => !p.archived && key(p.sku) === key(sku));
  return hit.length === 1 ? hit[0].id : null;
}
