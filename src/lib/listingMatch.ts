// Suggests which product a channel listing sells, from words alone (decision 284). Listing titles are written for search,
// so this only ever suggests; a person confirms. Exact SKU matches are linked by the database, not here.

export type MatchProduct = { id: string; name: string; sku: string; extra: string };
export type Suggestion = { id: string; likely: boolean };

const FILLER = new Set("a an and the of for to in on with your our by or from gift gifts present custom handmade new best cute idea ideas him her them boyfriend girlfriend dad mom men women kids lover birthday christmas holiday shop set".split(" "));

export function words(text: string): string[] {
  return [...new Set(text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !FILLER.has(w)).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)))];
}

/** A matcher over one catalogue: rare words (a model name) count for more than words most products share. */
export function matcher(products: MatchProduct[]) {
  const parsed = products.map((p) => ({ id: p.id, name: words(p.name), extra: words(p.extra) }));
  const seen = new Map<string, number>();
  for (const p of parsed) for (const w of new Set([...p.name, ...p.extra])) seen.set(w, (seen.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(1 + products.length / (seen.get(w) ?? 1));
  return (title: string, variation: string, limit = 3): Suggestion[] => {
    // Only the chosen values count: the option's own name ("Color: Clear") would otherwise match a product with "Color" in it.
    const values = variation.split(",").map((v) => v.slice(v.indexOf(":") + 1)).join(" ");
    const have = new Set(words(`${title} ${values}`));
    return parsed.map((p) => {
      const total = p.name.reduce((n, w) => n + weight(w), 0);
      const hit = p.name.filter((w) => have.has(w));
      const share = total ? hit.reduce((n, w) => n + weight(w), 0) / total : 0;
      const bonus = p.extra.filter((w) => have.has(w) && !p.name.includes(w)).length * 0.05;
      return { id: p.id, share, score: share + bonus, enough: hit.length >= Math.min(2, p.name.length) };
    })
      .filter((x) => x.enough && x.share >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x, i, all) => ({ id: x.id, likely: i === 0 && x.share >= 0.75 && (all.length === 1 || x.score - all[1].score >= 0.15) }));
  };
}
