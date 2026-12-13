"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { marginBasis, marginNote, marginPct, priceHint, tickPrice, type LatestOrderLine, type MarginBasis, type PriceIn } from "@/lib/margin";
import { money } from "@/lib/format";

type Api = {
  basis: MarginBasis;
  margin: number | null;
  note: string;
  hint: (priceId: string) => string;
  /** Ticks a price for margin on screen at once. */
  choose: (priceId: string) => void;
  /** Puts the screen back to what is saved (a tick that did not save). */
  revert: () => void;
  msrp: number | null;
  currency: string;
};
const Ctx = createContext<Api | null>(null);
export function useMargin(): Api {
  const v = useContext(Ctx) as Api | null;
  if (!v) throw new Error("useMargin needs a MarginProvider");
  return v;
}

/**
 * Holds a product's supplier prices on the screen so that ticking "Use for margin" changes the margin figure, its note and
 * the ticked box straight away (decision 97), without waiting for the page to be fetched again. The figures use the same rule
 * as the server (marginBasis); when the page data arrives it replaces what is held here.
 */
export function MarginProvider({ prices, latest, names, msrp, currency, children }: {
  prices: PriceIn[]; latest: LatestOrderLine | null; names: Record<string, string>; msrp: number | null; currency: string; children?: ReactNode;
}) {
  const sig = JSON.stringify([prices, latest, names, msrp]);
  const [local, setLocal] = useState<PriceIn[]>(prices);
  const saved = useRef(prices);
  // New data from the server (after a save, an order, a new price) replaces what the screen holds.
  useEffect(() => { saved.current = prices; setLocal(prices); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const api = useMemo<Api>(() => {
    const basis = marginBasis(local, latest);
    return {
      basis, margin: marginPct(msrp, basis.cost), note: marginNote(basis, local.length, names), msrp, currency,
      hint: (id) => priceHint(basis, id),
      choose: (id) => setLocal((cur) => tickPrice(cur, id, latest, Date.now())),
      revert: () => setLocal(saved.current),
    };
  }, [local, latest, names, msrp, currency]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

const cost4 = (currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** The body of the Margin card: the figure and where the cost came from. */
export function MarginCardBody() {
  const { margin, basis, note, msrp, currency } = useMargin();
  return (
    <>
      <div className="marginnum">{margin === null ? "—" : `${margin.toFixed(1)}%`}</div>
      <p className="muted small" style={{ marginBottom: 6 }}>
        {margin === null ? (msrp === null ? "Add an MSRP to see a margin. " : "") : <>MSRP {money(msrp, currency)} − cost {basis.cost === null ? "—" : cost4(currency).format(basis.cost)}, divided by MSRP. </>}
        {note}
      </p>
      <p className="muted small" style={{ margin: 0 }}>Freight is not counted in margin.</p>
    </>
  );
}

/** The margin figure for the Details list. */
export function MarginPct() {
  const { margin } = useMargin();
  return <>{margin === null ? "—" : `${margin.toFixed(1)}%`}</>;
}
