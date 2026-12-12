"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_FILE_BYTES, PHOTO_EXT, photoPath } from "@/lib/files";
import { shrink } from "@/lib/shrink";
import { createBrowserSupabase } from "@/lib/supabase/client";

type Info = { workspace_id: string; receipt_id: string; product_name: string; sku: string; receipt_number: string; cartons: number; photos: number; expires_at: string };
type Item = { id: string; file: File; url: string; status: "sending" | "sent" | "failed"; note?: string };

const PARALLEL = 3;

/** The page a phone opens from the QR code. No sign-in: the link itself is the permission (decision 69). */
export function CapturePhone({ token }: { token: string }) {
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<Info | null | undefined>(undefined); // undefined = loading, null = link not valid
  const [items, setItems] = useState<Item[]>([]);
  const [count, setCount] = useState(0);
  const queue = useRef<Item[]>([]);
  const active = useRef(0);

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

  const patch = (id: string, change: Partial<Item>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));

  async function send(item: Item, i: Info) {
    const fail = (note: string) => patch(item.id, { status: "failed", note });
    try {
      const f = item.file;
      if (!f.type.startsWith("image/")) return fail("Not a photo.");
      const small = await shrink(f, 1280, 0.72);
      const body: Blob = small ?? f;
      const type = small ? "image/jpeg" : f.type;
      if (!PHOTO_EXT[type]) return fail("Photo type not supported.");
      if (body.size > MAX_FILE_BYTES) return fail("Photo too large.");
      const supabase = createBrowserSupabase();
      const path = photoPath(i.workspace_id, i.receipt_id, crypto.randomUUID(), type, token);
      const up = await supabase.storage.from("workspace-files").upload(path, body, { contentType: type, upsert: false });
      if (up.error) return fail("Did not send. Check your connection, or the link may have ended.");
      const reg = await supabase.rpc("capture_add_photo", { p_link: token, p_path: path, p_content_type: type, p_size: body.size });
      if (reg.error) return fail("The link has ended. Ask for a new QR code.");
      setCount(reg.data as number);
      patch(item.id, { status: "sent", note: undefined });
    } catch {
      fail("Something went wrong.");
    }
  }

  function pump(i: Info) {
    while (active.current < PARALLEL && queue.current.length > 0) {
      const next = queue.current.shift()!;
      active.current++;
      send(next, i).finally(() => { active.current--; pump(i); });
    }
  }

  function add(files: FileList | null) {
    if (!files || files.length === 0 || !info) return;
    const fresh: Item[] = Array.from(files).map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), status: "sending" }));
    setItems((list) => [...fresh, ...list]);
    queue.current.push(...fresh);
    pump(info);
    if (cam.current) cam.current.value = "";
    if (lib.current) lib.current.value = "";
  }

  function retry(item: Item) {
    if (!info) return;
    patch(item.id, { status: "sending", note: undefined });
    queue.current.push(item);
    pump(info);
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
  const sending = items.filter((i) => i.status === "sending").length;
  return (
    <section className="card stack">
      <div>
        <p className="muted small" style={{ margin: 0 }}>Receipt {info.receipt_number}</p>
        <h1 style={{ fontSize: 22, margin: "2px 0" }}>{info.product_name}</h1>
        <p className="mono muted small" style={{ margin: 0 }}>{info.sku}</p>
      </div>
      <p><b>{count}</b> of {info.cartons} carton{info.cartons === 1 ? "" : "s"} photographed{sending > 0 ? ` · sending ${sending}…` : ""}</p>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.target.files)} />
      <input ref={lib} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} />
      <button type="button" className="primary bigbtn" onClick={() => cam.current?.click()}>Take a photo of a carton</button>
      <button type="button" onClick={() => lib.current?.click()}>Choose from my photos</button>
      {items.length > 0 && (
        <div className="pgrid">
          {items.map((it) => (
            <div key={it.id} className={`pcell ${it.status}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.url} alt="A photo you took" />
              {it.status === "sending" && <span className="pbadge">Sending…</span>}
              {it.status === "sent" && <span className="pbadge ok">Sent</span>}
              {it.status === "failed" && <button type="button" className="pbadge bad" onClick={() => retry(it)} title={it.note}>Retry</button>}
            </div>
          ))}
        </div>
      )}
      {items.some((i) => i.status === "failed") && <p className="alert" role="alert" style={{ margin: 0 }}>{items.find((i) => i.status === "failed")?.note} Tap Retry on the photo.</p>}
      <p className="muted small" style={{ margin: 0 }}>Photos go straight to the receipt on the computer. Keep taking photos while others send. You can close this page when everything says Sent.</p>
    </section>
  );
}
