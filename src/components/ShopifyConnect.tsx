"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FieldError } from "@/components/FieldError";
import { SHOP_HELP, normalizeShop } from "@/lib/shopifyShop";

/** The "Connect Shopify" box (decision 148): name the store, then Shopify asks you to approve read-only access to products. */
export function ShopifyConnectForm({ reconnect }: { reconnect?: boolean }) {
  const [shop, setShop] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [going, setGoing] = useState(false);
  function go(e: React.FormEvent) {
    e.preventDefault();
    const clean = normalizeShop(shop);
    if (!clean) { setProblem(shop.trim() ? SHOP_HELP : "Enter your store's Shopify address, for example your-store.myshopify.com."); return; }
    setProblem(null);
    setGoing(true);
    window.location.assign(`/api/shopify/start?shop=${encodeURIComponent(clean)}`);
  }
  return (
    <form onSubmit={go} noValidate className="stack" style={{ gap: 10 }}>
      <label className="field"><span>Store address</span>
        <input name="shop" value={shop} onChange={(e) => { setShop(e.target.value); setProblem(null); }} placeholder="your-store.myshopify.com" autoComplete="off" className={problem ? "invalid" : undefined} aria-invalid={problem ? true : undefined} />
        <FieldError message={problem} />
      </label>
      <button type="submit" className="primary" disabled={going}>{going ? "Opening Shopify…" : reconnect ? "Reconnect Shopify" : "Connect Shopify"}</button>
    </form>
  );
}

/** Disconnect with a confirmation modal (decision 141). */
export function DisconnectShopifyButton({ shop }: { shop: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <ActionForm name="workspace.disconnectShopify" success="Shopify disconnected" className="row" onDone={() => setAsking(false)}>
      <button type="button" onClick={() => setAsking(true)}>Disconnect</button>
      <ConfirmDialog open={asking} heading="Disconnect Shopify?" confirmLabel="Disconnect" cancelLabel="Keep it connected" danger afterSubmit={() => setAsking(false)} onCancel={() => setAsking(false)}>
        <p className="muted" style={{ marginTop: 0 }}>FetchSpress will forget its access to <b>{shop}</b>. Products already in your catalogue stay as they are. You can connect again at any time.</p>
      </ConfirmDialog>
    </ActionForm>
  );
}
