"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CollapsibleCard } from "@/components/CollapsibleCard";

/**
 * A Home card with two views (decisions 234 and 311): by order, or by product (each product on those orders, with its quantity and date).
 * Both are built on the server and passed in; each card's choice is remembered per browser.
 */
export function ViewCard({ id, heading, hint, aside, orders, products }: { id: string; heading: string; hint: ReactNode; aside: ReactNode; orders: ReactNode; products: ReactNode }) {
  const key = `fs:${id}-view`;
  const [view, setView] = useState<"orders" | "products">("orders");
  useEffect(() => {
    try { if (localStorage.getItem(key) === "products") setView("products"); } catch { /* storage blocked: it starts on orders */ }
  }, [key]);
  function pick(v: "orders" | "products") {
    setView(v);
    try { localStorage.setItem(key, v); } catch { /* the choice just is not remembered */ }
  }
  const toggle = (
    <div className="seg" role="group" aria-label={`${heading} view`}>
      <button type="button" aria-pressed={view === "orders"} onClick={() => pick("orders")}>Order view</button>
      <button type="button" aria-pressed={view === "products"} onClick={() => pick("products")}>Product view</button>
    </div>
  );
  return (
    <CollapsibleCard id={id} heading={heading} hint={hint} center={toggle} aside={aside}>
      {view === "orders" ? orders : products}
    </CollapsibleCard>
  );
}
