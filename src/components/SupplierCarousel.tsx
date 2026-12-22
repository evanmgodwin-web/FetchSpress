"use client";

import type { ReactNode } from "react";
import { CarouselNav, useCarouselTrack } from "@/components/CarouselNav";

/** The supplier price cards in a row you can scroll. The controls sit under the row and are the shared CarouselNav (decision 207). */
export function SupplierCarousel({ children, count }: { children?: ReactNode; count: number }) {
  const { track, view, go, measure, onKey } = useCarouselTrack(count);
  return (
    <div className="carwrap">
      <div ref={track} className="spgrid" role="region" aria-label="Supplier prices" tabIndex={0} onScroll={measure} onKeyDown={onKey}>
        {children}
      </div>
      <CarouselNav view={view} go={go} n={count} noun="supplier price" />
    </div>
  );
}
