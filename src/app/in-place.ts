"use server";

// Runs an existing form action without a page reload (decision 86). The action keeps its redirect-based style; here the
// redirect it ends with is read instead of followed: an error message becomes an error result, a redirect back to the same
// page becomes "saved in place", and a redirect to another page is handed back so the screen can open it.
import * as orders from "./(app)/orders/actions";
import * as catalogue from "./(app)/catalogue/actions";
import * as categories from "./(app)/catalogue/categories/actions";
import * as suppliers from "./(app)/suppliers/actions";
import * as workspace from "./(app)/workspace/actions";
import * as inventory from "./(app)/inventory/actions";
import { saveCapitalSaved } from "./(app)/finances/capital-actions";
import { clearSupplierPhoto } from "./(app)/suppliers/photo-actions";
import { clearProductImage } from "./(app)/catalogue/image-actions";
import { setProductNotes } from "./(app)/catalogue/notes-actions";
import { removeProductAttachment } from "./(app)/catalogue/attachment-actions";
import { removeOrderDocument } from "./(app)/orders/document-actions";
import type { Ask } from "@/lib/passedDates";
import { readRedirect, redirectTarget, type InPlaceResult } from "@/lib/redirectDigest";

type Act = (formData: FormData) => Promise<unknown>;
const REGISTRY: Record<string, Act> = {
  "orders.setTracking": orders.setTracking, "orders.recordPayment": orders.recordPayment, "orders.voidPayment": orders.voidPayment,
  "orders.addFreight": orders.addFreight, "orders.setProductionDays": orders.setProductionDays,
  "orders.saveCharge": orders.saveCharge,
  "orders.removeCharge": orders.removeCharge, "orders.saveInvoice": orders.saveInvoice, "orders.setOrderDate": orders.setOrderDate, "orders.setDeliveredDate": orders.setDeliveredDate, "orders.setCycleDate": orders.setCycleDate, "orders.saveOrderNotes": orders.saveOrderNotes, "orders.receiveInventory": orders.receiveInventory,
  "catalogue.addSupplierPrice": catalogue.addSupplierPrice, "catalogue.addPriceBookEntry": catalogue.addPriceBookEntry, "catalogue.saveSupplierPrice": catalogue.saveSupplierPrice,
  "catalogue.setSupplierMargin": catalogue.setSupplierMargin, "catalogue.reactivateSupplierPrice": catalogue.reactivateSupplierPrice,
  "catalogue.archiveSupplierPrice": catalogue.archiveSupplierPrice,
  "categories.addCategory": categories.addCategory, "categories.renameCategory": categories.renameCategory,
  "categories.deleteCategory": categories.deleteCategory, "categories.addSubcategory": categories.addSubcategory,
  "categories.renameSubcategory": categories.renameSubcategory, "categories.deleteSubcategory": categories.deleteSubcategory,
  "suppliers.saveSupplier": suppliers.saveSupplier, "suppliers.setDetail": suppliers.setSupplierDetail, "suppliers.setShipping": suppliers.setSupplierShipping, "suppliers.setSupplierArchived": suppliers.setSupplierArchived,
  "workspace.saveWorkspace": workspace.saveWorkspace, "workspace.setFeature": workspace.setFeature, "workspace.inviteMember": workspace.inviteMember,
  "workspace.cancelInvite": workspace.cancelInvite, "workspace.changeRole": workspace.changeRole, "workspace.checkShopify": () => workspace.checkShopify(), "workspace.disconnectShopify": () => workspace.disconnectShopify(), "workspace.removeMember": workspace.removeMember,
  // Actions that take ids and return an error text (or nothing) are wrapped to read their ids from the form.
  "suppliers.removePhoto": (fd) => clearSupplierPhoto(String(fd.get("id") ?? "")),
  "catalogue.setNotes": setProductNotes,
  "catalogue.removeImage": (fd) => clearProductImage(String(fd.get("id") ?? "")),
  "catalogue.removeAttachment": (fd) => removeProductAttachment(String(fd.get("product_id") ?? ""), String(fd.get("file_id") ?? "")),
  "orders.removeDocument": (fd) => removeOrderDocument(String(fd.get("order_id") ?? ""), String(fd.get("file_id") ?? "")),
  "finances.saveCapitalSaved": saveCapitalSaved,
  "inventory.breakCarton": inventory.breakCarton, "inventory.undoBreak": inventory.undoBreak, "inventory.setCartons": inventory.setCartonsOnHand,
};

export async function runInPlace(key: string, from: string, formData: FormData): Promise<InPlaceResult> {
  const act = Object.prototype.hasOwnProperty.call(REGISTRY, key) ? REGISTRY[key] : undefined;
  if (!act) return { ok: false, error: "That action is not available." };
  try {
    const out = await act(formData);
    if (out && typeof out === "object" && "ask" in out) return { ok: false, error: "", ask: (out as { ask: Ask }).ask };
    if (typeof out === "string" && out) return { ok: false, error: out }; // some actions return their error text
    return { ok: true, message: null, redirectTo: null };
  } catch (e) {
    const target = redirectTarget(e);
    const result = target === null ? null : readRedirect(target, from);
    if (result === null) throw e;
    return result;
  }
}
