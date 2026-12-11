import Link from "next/link";

export function InventoryTabs({ active }: { active: "onhand" | "received" }) {
  return (
    <div className="chips scroll" role="group" aria-label="Inventory view">
      <Link href="/inventory" className={`chip${active === "onhand" ? " on" : ""}`}>On hand</Link>
      <Link href="/inventory/received" className={`chip${active === "received" ? " on" : ""}`}>Received</Link>
    </div>
  );
}
