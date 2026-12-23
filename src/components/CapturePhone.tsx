"use client";

import { Sheet } from "@/components/Sheet";
import { useEffect, useRef, useState } from "react";
import { FunLoader } from "@/components/FunLoader";
import { MAX_FILE_BYTES, PHOTO_EXT, photoPath } from "@/lib/files";
import { shrink } from "@/lib/shrink";
import { createBrowserSupabase } from "@/lib/supabase/client";

type Info = { workspace_id: string; receipt_id: string; product_name: string; sku: string; receipt_number: string; cartons: number; photos: number; expires_at: string };
type Item = { id: string; file: File; url: string; status: "sending" | "sent" | "failed"; note?: string; path?: string };

const PARALLEL = 3;

/** The page a phone opens from the QR code. No sign-in: the link itself is the permission (decision 69). */
export function CapturePhone({ token }: { token: string }) {
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<Info | null | undefined>(undefined); // undefined = loading, null = link not valid
  const [items, setItems] = useState<Item[]>([]);
  const [count, setCount] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [finished, setFinished] = useState(false);
  const [askId, setAskId] = useState<string | null>(null); // the photo whose "Remove?" question is showing
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState("");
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

  const flagKey = `fs-capture-done-${token}`;
  useEffect(() => {
    try { if (localStorage.getItem(flagKey) === "1") setFinished(true); } catch { /* storage can be blocked; the page still works */ }
  }, [flagKey]);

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
      patch(item.id, { status: "sent", note: undefined, path });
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

  /** Takes back a photo from this phone: a sent one comes off the receipt too (a soft remove, like on the computer); one that failed is just dropped. */
  async function remove(item: Item) {
    setRemoveError("");
    if (item.status === "sent" && item.path) {
      setRemoving(item.id);
      const r = await createBrowserSupabase().rpc("capture_remove_photo", { p_link: token, p_path: item.path });
      setRemoving(null);
      if (r.error) { setRemoveError("Could not remove that photo. Check your connection, or the link may have ended."); return; }
      setCount(r.data as number);
    }
    queue.current = queue.current.filter((q) => q.id !== item.id);
    URL.revokeObjectURL(item.url);
    setItems((list) => list.filter((i) => i.id !== item.id));
    setAskId(null);
  }

  function finish() {
    setConfirming(false);
    setFinished(true);
    try { localStorage.setItem(flagKey, "1"); } catch { /* ignore */ }
    items.forEach((i) => URL.revokeObjectURL(i.url));
    setItems([]);
    try { window.close(); } catch { /* browsers only allow this for pages a script opened; the screen below says what to do */ }
  }
  function resume() {
    setFinished(false);
    try { localStorage.removeItem(flagKey); } catch { /* ignore */ }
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
  const failed = items.filter((i) => i.status === "failed").length;
  if (finished) {
    return (
      <section className="card stack" style={{ textAlign: "center" }}>
        <h1 style={{ fontSize: 22, margin: "8px 0 0" }}>All done</h1>
        <p className="muted" style={{ margin: 0 }}>Your photos are saved on the receipt. You can close this page now.</p>
        <button type="button" className="linkbtn" onClick={resume}>I need to take more photos</button>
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
      {sending > 0 && <FunLoader kind="upload" label={`Sending ${sending} photo${sending === 1 ? "" : "s"}`} compact />}
      <p><b>{count}</b> of {info.cartons} carton{info.cartons === 1 ? "" : "s"} photographed{sending > 0 ? ` · sending ${sending}…` : ""}</p>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.target.files)} />
      <input ref={lib} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} />
      <button type="button" className="primary bigbtn" onClick={() => cam.current?.click()}>Take a photo of a carton</button>
      <button type="button" onClick={() => lib.current?.click()}>Choose from my photos</button>
      {items.length > 0 && (
        <div className="phgrid">
          {items.map((it) => (
            <div key={it.id} className={`pcell ${it.status}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.url} alt="A photo you took" />
              {it.status === "sending" && <span className="pbadge">Sending…</span>}
              {it.status === "sent" && <span className="pbadge ok">Sent</span>}
              {it.status === "failed" && <button type="button" className="pbadge bad" onClick={() => retry(it)} data-tip={it.note}>Retry</button>}
              {it.status !== "sending" && (askId === it.id ? (
                <span className="pconfirm" role="group" aria-label="Remove this photo?">
                  <button type="button" className="bad" disabled={removing === it.id} onClick={() => remove(it)}>Remove</button>
                  <button type="button" onClick={() => setAskId(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="px" aria-label="Remove this photo" onClick={() => setAskId(it.id)}>×</button>
              ))}
            </div>
          ))}
        </div>
      )}
      {removeError && <p className="alert" role="alert" style={{ margin: 0 }}>{removeError}</p>}
      {items.some((i) => i.status === "failed") && <p className="alert" role="alert" style={{ margin: 0 }}>{items.find((i) => i.status === "failed")?.note} Tap Retry on the photo.</p>}
      <button type="button" onClick={() => setConfirming(true)}>I&rsquo;m done</button>
      <p className="muted small" style={{ margin: 0 }}>Photos go straight to the receipt on the computer. Keep taking photos while others send.</p>
      <Sheet open={confirming} onClose={() => setConfirming(false)} heading="Finish on this phone?"
        footer={<>
          <button type="button" className="primary bigbtn" onClick={finish} disabled={sending > 0}>Yes, I&rsquo;m done</button>
          <button type="button" onClick={() => setConfirming(false)}>Keep taking photos</button>
        </>}>
        {sending > 0 ? (
          <p className="alert" role="alert">{sending} photo{sending === 1 ? " is" : "s are"} still sending. Wait until they say Sent.</p>
        ) : failed > 0 ? (
          <p className="alert" role="alert">{failed} photo{failed === 1 ? " did" : "s did"} not send. Go back and tap Retry, or finish anyway to leave {failed === 1 ? "it" : "them"} out.</p>
        ) : (
          <p className="muted" style={{ marginTop: 0 }}>{count} photo{count === 1 ? "" : "s"} saved on the receipt. Photos you already sent stay saved.</p>
        )}
      </Sheet>
    </section>
  );
}
