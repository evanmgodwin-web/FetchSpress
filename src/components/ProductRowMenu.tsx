"use client";

import { useRouter } from "next/navigation";
import { archiveProducts } from "@/app/(app)/catalogue/product-bulk-actions";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { useToast } from "@/components/Toast";

/** The overflow menu on a Catalogue row or card. An archived product also gets Restore, first in the list (decision 328). */
export function ProductRowMenu({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const { toast } = useToast();
  const router = useRouter();
  const restore = async () => {
    try {
      const r = await archiveProducts([id], false);
      if (!r.ok) { toast(r.message ?? "That could not be saved.", { kind: "error" }); return; }
      toast(`Restored ${name}.`);
      router.refresh();
    } catch { toast("The connection was interrupted.", { kind: "error" }); }
  };
  const items: RowMenuItem[] = [
    ...(archived ? [{ label: "Restore", icon: "restore" as const, onSelect: () => void restore() }] : []),
    { label: "Edit product", icon: "edit", href: `/catalogue/${id}/edit` },
    { label: "New order", icon: "neworder", href: `/orders/new?product=${id}` },
    { label: "View details", icon: "view", href: `/catalogue/${id}` },
  ];
  return <RowMenu label={`More actions for ${name}`} items={items} />;
}
