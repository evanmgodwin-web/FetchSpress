import { Avatar } from "@/components/Avatar";
import { THUMBS_SHOWN, type OrderThumbs } from "@/lib/orderThumbs";

/** The first few products of an order as small pictures, then "+N" for the rest (decision 161). Sits above the supplier name on an order card. */
export function OrderThumbStrip({ thumbs }: { thumbs: OrderThumbs | undefined }) {
  if (!thumbs || thumbs.items.length === 0) return null;
  const more = thumbs.total - THUMBS_SHOWN;
  return (
    <div className="othumbs" role="img" aria-label={`${thumbs.total} product${thumbs.total === 1 ? "" : "s"}: ${thumbs.items.map((i) => i.name).join(", ")}${more > 0 ? ` and ${more} more` : ""}`}>
      {thumbs.items.map((it, i) => it.url
        /* eslint-disable-next-line @next/next/no-img-element */
        ? <img key={i} className="thumb" src={it.url} alt="" loading="lazy" decoding="async" />
        : <span key={i} className="thumb thumbav"><Avatar name={it.name} /></span>)}
      {more > 0 && <span className="thumbmore">+{more}</span>}
    </div>
  );
}
