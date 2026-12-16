// Reads products straight from a connected Shopify store (backlog 64) and turns them into the same "feed" the CSV import
// uses, so the mapping, review, undo and picture steps stay exactly the same. Read-only (read_products).
import type { FeedProduct, FeedVariant } from "@/lib/shopifyImport";
import { SHOPIFY_API_VERSION } from "@/lib/shopifyAuth";

export const PAGE = 15, VARIANTS_PER_PRODUCT = 50, MAX_PRODUCTS = 5000;

export const PRODUCTS_QUERY = `query Products($first: Int!, $after: String) {
  products(first: $first, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id handle title vendor productType status
      collections(first: 5) { nodes { title } }
      featuredMedia { preview { image { url } } }
      variants(first: ${VARIANTS_PER_PRODUCT}) {
        pageInfo { hasNextPage }
        nodes { id sku barcode price title selectedOptions { value } image { url } }
      }
    }
  }
}`;

export type GqlProduct = {
  collections?: { nodes?: { title?: string | null }[] } | null;
  id?: string; handle?: string | null; title?: string | null; vendor?: string | null; productType?: string | null; status?: string | null;
  featuredMedia?: { preview?: { image?: { url?: string | null } | null } | null } | null;
  variants?: { pageInfo?: { hasNextPage?: boolean }; nodes?: {
    id?: string; sku?: string | null; barcode?: string | null; price?: string | null; title?: string | null;
    selectedOptions?: { value?: string | null }[]; image?: { url?: string | null } | null }[] } | null;
};

/** Shopify's built-in "Home page" collection holds nearly everything, so it is not a useful Category: the first other collection is used. */
export function firstCollection(n: GqlProduct): string {
  const titles = (n.collections?.nodes ?? []).map((c) => (c.title ?? "").trim()).filter(Boolean);
  return titles.find((t) => t.toLowerCase() !== "home page") ?? "";
}

/** Shopify's reply, shaped like the rows the CSV reader produces. `truncated` counts products with more variants than we read. */
export function feedFromProducts(nodes: GqlProduct[]): { products: FeedProduct[]; truncated: number } {
  const products: FeedProduct[] = [];
  let truncated = 0;
  for (const n of nodes) {
    const vs = n.variants?.nodes ?? [];
    if (n.variants?.pageInfo?.hasNextPage) truncated++;
    const variants: FeedVariant[] = vs.map((v) => {
      const opts = (v.selectedOptions ?? []).map((o) => (o.value ?? "").trim()).filter((o) => o && o.toLowerCase() !== "default title");
      return {
        shopifyId: v.id, sku: (v.sku ?? "").trim(), barcode: (v.barcode ?? "").trim(), price: (v.price ?? "").trim(), cost: "",
        variantTitle: opts.join(" / "), image: v.image?.url ?? "",
      };
    });
    if (variants.length === 0) continue;
    products.push({
      shopifyId: n.id, handle: n.handle ?? n.id ?? "", title: (n.title ?? "").trim(), vendor: (n.vendor ?? "").trim(), type: (n.productType ?? "").trim(),
      collection: firstCollection(n), status: (n.status ?? "active").toLowerCase(), image: n.featuredMedia?.preview?.image?.url ?? "", variants,
    });
  }
  return { products, truncated };
}

async function graphql(shop: string, token: string, variables: { first: number; after: string | null }, retried = false): Promise<{ products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlProduct[] } }> {
  const res = await fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query: PRODUCTS_QUERY, variables }), cache: "no-store",
  });
  if (res.status === 429 && !retried) { await new Promise((r) => setTimeout(r, 1500)); return graphql(shop, token, variables, true); }
  if (!res.ok) {
    const why = res.status === 401 ? "Shopify says the access token is not valid" : res.status === 403 ? "Shopify refused access" : "Shopify answered with an error";
    throw new Error(`${why} (${res.status}). If this keeps happening, disconnect and connect again.`);
  }
  const json = (await res.json()) as { data?: { products?: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlProduct[] } }; errors?: { message?: string; extensions?: { code?: string } }[] };
  if (json.errors?.some((e) => e.extensions?.code === "THROTTLED") && !retried) { await new Promise((r) => setTimeout(r, 1500)); return graphql(shop, token, variables, true); }
  if (json.errors?.length || !json.data?.products) throw new Error(`Shopify could not list the products: ${json.errors?.[0]?.message ?? "no data came back"}.`);
  return { products: json.data.products };
}

/** Every product in the store, a page at a time (the cap keeps one request from running away). */
export async function fetchShopifyFeed(shop: string, token: string): Promise<{ products: FeedProduct[]; truncated: number; capped: boolean }> {
  const nodes: GqlProduct[] = [];
  let after: string | null = null, capped = false;
  for (;;) {
    const { products } = await graphql(shop, token, { first: PAGE, after });
    nodes.push(...products.nodes);
    if (!products.pageInfo.hasNextPage) break;
    if (nodes.length >= MAX_PRODUCTS) { capped = true; break; }
    after = products.pageInfo.endCursor;
  }
  return { ...feedFromProducts(nodes), capped };
}
