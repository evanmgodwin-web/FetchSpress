"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_FILE_BYTES, PHOTO_EXT, photoPath } from "@/lib/files";
import { shrink } from "@/lib/shrink";
import { createBrowserSupabase } from "@/lib/supabase/client";

type Info = { workspace_id: string; receipt_id: string; product_name: string; sku: string; receipt_number: string; cartons: number; photos: number; expires_at: string };

/** The page a phone opens from the QR code. No sign-in: the link itself is the permission (decision 69). */
export function CapturePhone({ token }: { token: string }) {
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<Info | null | undefined>(undefined); // undefined = loading, null = link not valid
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    createBrowserSupabase().rpc("capture_info", { p_link: token }).then((r: { data: unknown; error: unknown }) => {
      if (!alive) return;
      const data = r.error ? null : (r.data as Info | null);
      setInfo(data);
      if (data) setCount(data.photos);
    });
    return () => { alive = false; };
  }, [token]);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0 || !info) return;
    setMessage(null);
    const list = Array.from(files);
    const supabase = createBrowserSupabase();
    let done = 0;
    try {
      for (const f of list) {
        setBusy(`Sending ${done + 1} of ${list.length}…`);
        if (!f.type.startsWith("image/")) { setMessage("Choose photos only."); continue; }
        const small = await shrink(f, 1280, 0.72);
        const body: Blob = small ?? f;
        const type = small ? "image/jpeg" : f.type;
        if (!PHOTO_EXT[type]) { setMessage("That photo type is not supported."); continue; }
        if (body.size > MAX_FILE_BYTES) { setMessage("A photo is too large."); continue; }
        const path = photoPath(info.workspace_id, info.receipt_id, crypto.randomUUID(), type, token);
        const up = await supabase.storage.from("workspace-files").upload(path, body, { contentType: type, upsert: false });
        if (up.error) { setMessage("This link has ended, or the connection failed. Ask for a new QR code if it keeps happening."); break; }
        const reg = await supabase.rpc("capture_add_photo", { p_link: token, p_path: path, p_content_type: type, p_size: body.size });
        if (reg.error) { setMessage("This link has ended. Ask for a new QR code."); break; }
        setCount(reg.data as number);
        setThumbs((t) => [URL.createObjectURL(body), ...t]);
        done++;
      }
    } catch {
      setMessage("Something went wrong. Try again.");
    } finally {
      setBusy(null);
      if (cam.current) cam.current.value = "";
      if (lib.current) lib.current.value = "";
    }
  }

  if (info === undefined) return <p className="muted">Checking the link…</p>;
  if (info === null) {
    return (
      <section className="card">
        <h1 style={{ fontSize: 20 }}>This link has ended</h1>
        <p className="muted">Photo links work for 2 hours and stop when someone presses Done. Ask for a new QR code on the receipt page.</p>
      </section>
    );
  }
  return (
    <section className="card stack">
      <div>
        <p className="muted small" style={{ margin: 0 }}>Receipt {info.receipt_number}</p>
        <h1 style={{ fontSize: 22, margin: "2px 0" }}>{info.product_name}</h1>
        <p className="mono muted small" style={{ margin: 0 }}>{info.sku}</p>
      </div>
      <p><b>{count}</b> of {info.cartons} carton{info.cartons === 1 ? "" : "s"} photographed</p>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => upload(e.target.files)} />
      <input ref={lib} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
      <button type="button" className="primary bigbtn" disabled={!!busy} onClick={() => cam.current?.click()}>{busy ?? "Take a photo of a carton"}</button>
      <button type="button" disabled={!!busy} onClick={() => lib.current?.click()}>Choose from my photos</button>
      {message && <p className="alert" role="alert" style={{ margin: 0 }}>{message}</p>}
      {thumbs.length > 0 && (
        <div className="pgrid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumbs.map((u) => <img key={u} src={u} alt="A photo you just sent" />)}
        </div>
      )}
      <p className="muted small" style={{ margin: 0 }}>Photos go straight to the receipt on the computer. You can close this page when you are done.</p>
    </section>
  );
}
