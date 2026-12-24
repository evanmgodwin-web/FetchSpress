import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/Avatar";
import { Chip } from "@/components/Chip";
import type { PaneModel, PaneStat } from "@/components/SidePane";
import { stockChip } from "@/lib/stockChip";

type Stock = Parameters<typeof stockChip>[0] & { cartons: number };

/**
 * The top of a product, shared by the Catalogue preview and the product page (decision 271), so moving between them looks like one thing:
 * picture, status chip, title, SKU and barcode, categories and the first stats. Each caller adds its own buttons and any further stats.
 */
export function productHeader(p: {
  name: string; sku: string; gtin: string | null; imageUrl: string | null; crumbs: string[]; categories: string[];
  msrp: string; margin: ReactNode; stock: Stock | null;
}): Pick<PaneModel, "kind" | "crumbs" | "code" | "image" | "chip" | "title" | "meta" | "tags"> & { stats: PaneStat[] } {
  const chip = p.stock ? stockChip(p.stock) : null;
  const low = p.stock?.status === "reorder" || p.stock?.status === "out";
  return {
    kind: "product",
    crumbs: p.crumbs,
    code: p.sku,
    // eslint-disable-next-line @next/next/no-img-element
    image: p.imageUrl ? <img src={p.imageUrl} alt={p.name} /> : <Avatar name={p.name} />,
    chip: chip ? (chip.href ? <Link href={chip.href} className="onorderchip"><Chip tone={chip.tone}>{chip.label}</Chip></Link> : <Chip tone={chip.tone}>{chip.label}</Chip>) : undefined,
    title: p.name,
    meta: <>{p.sku}{p.gtin ? ` · ${p.gtin}` : ""}</>,
    tags: p.categories.length === 0 ? <Chip>No category</Chip> : p.categories.map((c) => <Chip key={c}>{c}</Chip>),
    stats: [
      { label: "MSRP", value: p.msrp },
      { label: "Margin", value: p.margin },
      { label: "In stock", value: p.stock ? `${p.stock.cartons} ${p.stock.cartons === 1 ? "carton" : "cartons"}` : "—", tone: low ? "bad" : undefined },
    ],
  };
}
