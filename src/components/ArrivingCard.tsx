"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CollapsibleCard } from "@/components/CollapsibleCard";

const KEY = "fs:home-arriving-view";

/**
 * The Arriving soon card with its two views (decision 234): by order (the orders that have shipped) or by product (each product on its way,
 * with its quantity and the estimated arrival). Both are built on the server and passed in; the choice is remembered per browser.
 */
export function ArrivingCard({ hint, aside, orders, products }: { hint: ReactNode; aside: ReactNode; orders: ReactNode; products: ReactNode }) {
  const [view, setView] = useState<"orders" | "products">("orders");
  useEffect(() => {
    try { if (localStorage.getItem(KEY) === "products") setView("products"); } catch { /* storage blocked: it starts on orders */ }
  }, []);
  function pick(v: "orders" | "products") {
    setView(v);
    try { localStorage.setItem(KEY, v); } catch { /* the choice just is not remembered */ }
  }
  const toggle = (
    <div className="seg" role="group" aria-label="Arriving soon view">
      <button type="button" aria-pressed={view === "orders"} onClick={() => pick("orders")}>Order view</button>
      <button type="button" aria-pressed={view === "products"} onClick={() => pick("products")}>Product view</button>
    </div>
  );
  return (
    <CollapsibleCard id="home-arriving" heading="Arriving soon" hint={hint} center={toggle} aside={aside}>
      {view === "orders" ? orders : products}
    </CollapsibleCard>
  );
}
