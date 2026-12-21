"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UnsavedGuard, navigateAfterSave } from "@/components/UnsavedGuard";
import { useFormDirty } from "@/lib/useFormDirty";
import { clearFieldErrors, showFieldErrors } from "@/lib/fieldErrorsDom";
import { useToast } from "@/components/Toast";
import { FunLoader } from "@/components/FunLoader";
import { MAX_FILE_BYTES, storagePath } from "@/lib/files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { shrink } from "@/lib/shrink";
import { setProductImage } from "@/app/(app)/catalogue/image-actions";

export type ProductValues = {
  id?: string; name?: string; sku?: string; gtin?: string | null; msrp?: number | string | null;
  length_value?: number | string | null; width_value?: number | string | null; height_value?: number | string | null; dimension_unit?: string; notes?: string | null;
};
/** Set when this form is filling in a copy of another product (decision 168). */
export type CopyFrom = { id: string; name: string; suppliers: { name: string; cost: number }[]; imageUrl?: string; imageName?: string };
type Named = { id: string; name: string };
type Subcategory = Named & { category_id: string };

const v = (x: number | string | null | undefined): string => (x === null || x === undefined ? "" : String(x));

export function ProductForm({ action, product, categories, subcategories, memberships, submitLabel, workspaceId, copyFrom }: {
  action: (formData: FormData) => Promise<{ error: string; fields?: Record<string, string> } | { id: string } | void>; product?: ProductValues; categories: Named[]; subcategories: Subcategory[];
  /** The product's categories now, as keys ("b:<category>" or "s:<category>:<subcategory>"); none for a new product. */
  memberships?: string[]; submitLabel: string;
  /** Given on the new-product screen: lets the person choose or paste a picture to attach once the product is created. */
  workspaceId?: string;
  copyFrom?: CopyFrom;
}) {
  const [picked, setPicked] = useState<string[]>(memberships ?? []);
  const labelOf = (key: string): string => {
    const p = key.split(":");
    const c = categories.find((x) => x.id === p[1])?.name ?? "";
    const s = p[0] === "s" ? subcategories.find((x) => x.id === p[2])?.name : null;
    return s ? `${c} · ${s}` : c;
  };
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [wait, setWait] = useState<string | null>(null);
  const canAddImage = !product?.id && !!workspaceId;
  const typed = useFormDirty(formRef);
  const firstPick = useRef(true);
  // Adding or removing a category is not a typed change, so tell the unsaved-changes check about it.
  useEffect(() => {
    if (firstPick.current) { firstPick.current = false; return; }
    formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [picked]);
  // The picture copied from another product is there from the start, so it is not an unsaved change until it is swapped or removed.
  const copiedImage = useRef<File | null>(null);
  const dirty = typed.dirty || (!!image && image !== copiedImage.current); // a chosen picture is an unsaved change too
  // Duplicating a product: fetch its picture (a short-lived address made by the page) and treat it as the chosen image.
  useEffect(() => {
    const url = copyFrom?.imageUrl;
    if (!url || !canAddImage) return;
    let live = true;
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("fetch");
        const blob = await res.blob();
        if (!live || !blob.type.startsWith("image/")) return;
        const file = new File([blob], copyFrom?.imageName || "image", { type: blob.type });
        copiedImage.current = file;
        setImage((cur) => cur ?? file);
      } catch {
        if (live) setImageNote("The picture could not be copied. You can add one yourself.");
      }
    })();
    return () => { live = false; };
  }, [copyFrom?.imageUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  function chooseImage(file: File | undefined | null) {
    if (!file) return;
    setImageNote(null);
    if (!file.type.startsWith("image/")) return setImageNote("Choose a photo (JPEG, PNG, WebP or HEIC).");
    setImage(file);
  }
  useEffect(() => {
    if (!image) { setPreview(null); return; }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  // Paste an image with Ctrl+V or ⌘V, unless the person is typing in a field.
  useEffect(() => {
    if (!canAddImage) return;
    function onPaste(e: ClipboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === "file" && i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      chooseImage(file);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [canAddImage]);

  /** Uploads the chosen picture for the product that was just created. Returns a message when it did not attach. */
  async function attachImage(productId: string, file: File): Promise<string | null> {
    try {
      setWait("Getting your photo ready…");
      const small = await shrink(file, 1600);
      const body: Blob = small ?? file;
      const type = small ? "image/jpeg" : file.type;
      const base = file.name.replace(/\.[^.]+$/, "") || "photo";
      const name = small ? `${base}.jpg` : file.name;
      if (body.size > MAX_FILE_BYTES) return "That photo is larger than 25 MB.";
      const id = crypto.randomUUID();
      const path = storagePath(workspaceId as string, id, name);
      setWait("Uploading your photo…");
      const up = await createBrowserSupabase().storage.from("workspace-files").upload(path, body, { contentType: type, upsert: false });
      if (up.error) return "The upload did not work.";
      setWait("Saving it…");
      return await setProductImage(productId, { id, path, name, type, size: body.size });
    } catch {
      return "The upload did not work.";
    }
  }

  // The form is submitted from here, not as a plain form action, so that a failed save leaves everything typed in place (decision 85).
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const form = e.currentTarget;
      clearFieldErrors(form);
      const fd = new FormData(form);
      fd.set("no_redirect", "1"); // this form opens the product itself, after attaching any picture
      const res = await action(fd);
      if (res && "error" in res) {
        // Problems with fields show on the fields, all at once; anything else is a toast (decision 107).
        const leftover = res.fields ? showFieldErrors(form, res.fields) : [res.error];
        if (leftover.length) toast(leftover.join(" "), { kind: "error", persistent: true });
      }
      else if (res && "id" in res) {
        // The product exists now. A picture that fails to attach never undoes it.
        const problem = image ? await attachImage(res.id, image) : null;
        navigateAfterSave(router, `/catalogue/${res.id}${problem ? `?error=${encodeURIComponent(`The product was created, but its picture did not attach (${problem}) Add it here.`)}` : ""}`);
        return;
      }
    } catch (err) {
      // A successful save redirects, which the framework signals by throwing; let it through.
      if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
      toast("The product could not be saved. Check your connection and try again.", { kind: "error", persistent: true });
    } finally {
      setBusy(false);
      setWait(null);
    }
  }

  return (
    <>
    <UnsavedGuard dirty={dirty} />
    <form ref={formRef} onSubmit={submit} noValidate className="stack">
      {product?.id && <input type="hidden" name="id" value={product.id} />}
      {copyFrom && <input type="hidden" name="copy_from" value={copyFrom.id} />}
      {copyFrom && copyFrom.suppliers.length > 0 && <input type="hidden" name="copy_suppliers" value="1" />}
      <label>Name<input name="name" required defaultValue={product?.name ?? ""} maxLength={200} /></label>
      <label>SKU<input name="sku" required defaultValue={product?.sku ?? ""} maxLength={80} className="mono" /></label>
      <fieldset className="catpick">
        <legend>Categories</legend>
        <div className="tags" aria-live="polite">
          {picked.length === 0 && <span className="muted small">Not in any category yet.</span>}
          {picked.map((k) => (
            <span key={k} className="chip catchip">
              <input type="hidden" name="membership" value={k} />
              {labelOf(k)}
              <button type="button" aria-label={`Remove from ${labelOf(k)}`} onClick={() => setPicked((p) => p.filter((x) => x !== k))}>×</button>
            </span>
          ))}
        </div>
        <select name="membership_pick" aria-label="Add to a category" defaultValue="" onChange={(e) => {
          // Not a controlled select: the unsaved-changes check re-renders on the "input" event that comes just before "change", and a
          // controlled value would reset the choice before it could be read. Read it, then put the box back to its first line.
          const k = e.target.value;
          e.target.value = "";
          if (k) setPicked((p) => (p.includes(k) ? p : [...p.filter((x) => !(k.startsWith("s:") && x === `b:${k.split(":")[1]}`)), k]));
        }}>
          <option value="">Add to a category…</option>
          {categories.map((b) => (
            <optgroup key={b.id} label={b.name}>
              {!picked.includes(`b:${b.id}`) && !picked.some((k) => k.startsWith(`s:${b.id}:`)) && <option value={`b:${b.id}`}>{b.name} (category only)</option>}
              {subcategories.filter((s) => s.category_id === b.id && !picked.includes(`s:${b.id}:${s.id}`)).map((s) => (
                <option key={s.id} value={`s:${b.id}:${s.id}`}>{b.name} › {s.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="muted small">A product can be in as many categories and subcategories as fit. <a href="/catalogue/categories">Manage categories and subcategories</a></span>
      </fieldset>
      <div className="two">
        <label>MSRP<input name="msrp" inputMode="decimal" defaultValue={v(product?.msrp)} placeholder="0.00" /></label>
        <label>GTIN / barcode<input name="gtin" inputMode="numeric" defaultValue={product?.gtin ?? ""} placeholder="8, 12, 13 or 14 digits" className="mono" /></label>
      </div>
      <fieldset className="dims">
        <legend>Carton or product size (length × width × height)</legend>
        <input name="length_value" inputMode="decimal" placeholder="L" defaultValue={v(product?.length_value)} aria-label="Length" />
        <input name="width_value" inputMode="decimal" placeholder="W" defaultValue={v(product?.width_value)} aria-label="Width" />
        <input name="height_value" inputMode="decimal" placeholder="H" defaultValue={v(product?.height_value)} aria-label="Height" />
        <select name="dimension_unit" defaultValue={product?.dimension_unit ?? "mm"} aria-label="Unit">
          <option value="mm">mm</option><option value="cm">cm</option><option value="in">in</option>
        </select>
      </fieldset>
      {canAddImage && (
        <div className="field">
          <span>Image (optional)</span>
          <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { chooseImage(e.target.files?.[0]); e.target.value = ""; }} />
          <div className="row" style={{ gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            {preview && <img src={preview} alt="Chosen product image" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8, border: "1px solid var(--line)" }} />}
            <button type="button" disabled={busy} onClick={() => picker.current?.click()}>{image ? "Choose a different image" : "Add image"}</button>
            {image && <button type="button" className="linkbtn" disabled={busy} onClick={() => setImage(null)}>Remove</button>}
            {!image && <span className="muted small">or paste an image (Ctrl+V / ⌘V). It is added when you create the product.</span>}
          </div>
          {imageNote && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{imageNote}</p>}
        </div>
      )}
      {copyFrom && copyFrom.suppliers.length > 0 && (
        <div className="field">
          <span>Suppliers copied</span>
          <p className="muted small" style={{ margin: 0 }}>{copyFrom.suppliers.map((s) => `${s.name} · ${s.cost.toFixed(2)}`).join("  |  ")}. They are added with their prices when you create the product; you can change them on its page.</p>
        </div>
      )}
      {wait && <FunLoader kind="upload" label={wait} compact />}
      <label>Notes<textarea name="notes" rows={3} defaultValue={product?.notes ?? ""} /></label>
      <div className="row"><button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : submitLabel}</button></div>
    </form>
    </>
  );
}
