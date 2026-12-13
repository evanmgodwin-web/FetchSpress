"use client";

import { Chip } from "@/components/Chip";
import { useEffect, useRef, useState } from "react";
import { FunLoader } from "@/components/FunLoader";
import { useRouter } from "next/navigation";
import { MAX_FILE_BYTES, PHOTO_EXT, photoPath } from "@/lib/files";
import { shrink } from "@/lib/shrink";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { addReceiptPhoto, endCapture, removeReceiptPhoto, startCapture } from "@/app/(app)/inventory/photo-actions";
import { QrCode } from "@/components/QrCode";

type Props = {
  workspaceId: string;
  receiptId: string;
  lineId: string;
  productName: string;
  cartons: number;
  photos: { id: string; url: string | null }[];
};

export function CartonPhotos({ workspaceId, receiptId, lineId, productName, cartons, photos }: Props) {
  const router = useRouter();
  const pick = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [qr, setQr] = useState<{ url: string; expiresAt: string } | null>(null);
  const missing = Math.max(0, cartons - photos.length);

  // While a phone is taking photos, look for new ones every few seconds.
  useEffect(() => {
    if (!qr) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [qr, router]);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setMessage(null);
    const list = Array.from(files);
    const supabase = createBrowserSupabase();
    let done = 0;
    try {
      for (const f of list) {
        setBusy(`Uploading ${done + 1} of ${list.length}…`);
        setProg({ done, total: list.length });
        if (!f.type.startsWith("image/")) { setMessage("Choose photos (JPEG, PNG, WebP or HEIC)."); continue; }
        const small = await shrink(f, 1280, 0.72);
        const body: Blob = small ?? f;
        const type = small ? "image/jpeg" : f.type;
        if (!PHOTO_EXT[type]) { setMessage("That photo type is not supported."); continue; }
        if (body.size > MAX_FILE_BYTES) { setMessage("A photo is larger than 25 MB."); continue; }
        const path = photoPath(workspaceId, receiptId, crypto.randomUUID(), type);
        const up = await supabase.storage.from("workspace-files").upload(path, body, { contentType: type, upsert: false });
        if (up.error) { setMessage("The upload did not work. Check your connection and try again."); break; }
        const problem = await addReceiptPhoto(receiptId, lineId, { path, type, size: body.size });
        if (problem) { setMessage(problem); break; }
        done++;
      }
    } catch {
      setMessage("The upload did not work. Try again.");
    } finally {
      setBusy(null);
      setProg(null);
      if (pick.current) pick.current.value = "";
      if (cam.current) cam.current.value = "";
      router.refresh();
    }
  }

  async function remove(photoId: string) {
    setMessage(null);
    setConfirmId(null);
    const problem = await removeReceiptPhoto(receiptId, photoId);
    if (problem) setMessage(problem);
    router.refresh();
  }

  async function openQr() {
    setMessage(null);
    const r = await startCapture(lineId);
    if ("error" in r) return setMessage(r.error);
    setQr(r);
  }
  async function closeQr() {
    setQr(null);
    await endCapture(lineId);
    router.refresh();
  }

  return (
    <div className="cphotos">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <span className="small muted">{photos.length} of {cartons} carton photo{cartons === 1 ? "" : "s"}</span>
        {missing > 0 ? <Chip tone="warn">{missing} missing</Chip> : <Chip tone="good">All photographed</Chip>}
      </div>

      {photos.length > 0 && (
        <div className="phgrid">
          {photos.map((p) => (
            <div key={p.id} className="pcell">
              {p.url
                // eslint-disable-next-line @next/next/no-img-element
                ? <a href={p.url} target="_blank" rel="noopener noreferrer"><img src={p.url} alt={`Carton photo of ${productName}`} loading="lazy" /></a>
                : <span className="pgone">Photo</span>}
              {confirmId === p.id ? (
                <span className="pconfirm" role="group" aria-label="Remove this photo?">
                  <button type="button" className="bad" onClick={() => remove(p.id)}>Remove</button>
                  <button type="button" onClick={() => setConfirmId(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="px" aria-label="Remove this photo" onClick={() => setConfirmId(p.id)}>×</button>
              )}
            </div>
          ))}
        </div>
      )}

      {qr && (
        <div className="qrpanel" role="region" aria-label="Phone photo capture">
          <div className="qrbox"><QrCode text={qr.url} size={176} label="QR code to open the photo page on your phone" /></div>
          <div className="qrtext">
            <b>Photograph each carton with your phone.</b>
            <p>Point your phone&rsquo;s camera at this code and open the link. No sign-in needed. Photos appear here as they are taken.</p>
            <p className="muted small">The link works for 2 hours, only for adding photos of this product, and stops when you press Done.</p>
            <button type="button" className="primary" onClick={closeQr}>Done</button>
          </div>
        </div>
      )}

      {prog && <FunLoader kind="upload" label="Uploading carton photos" done={prog.done} total={prog.total} compact />}
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <button type="button" onClick={qr ? closeQr : openQr} disabled={!!busy}>{qr ? "Hide phone code" : "Use phone camera (QR)"}</button>
        <button type="button" onClick={() => cam.current?.click()} disabled={!!busy}>Take photo</button>
        <button type="button" onClick={() => pick.current?.click()} disabled={!!busy}>{busy ?? "Upload from this computer"}</button>
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => upload(e.target.files)} />
        <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
      </div>
      {message && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{message}</p>}
    </div>
  );
}
