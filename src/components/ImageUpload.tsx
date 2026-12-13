"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_FILE_BYTES, storagePath } from "@/lib/files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { shrink } from "@/lib/shrink";
import { FunLoader } from "@/components/FunLoader";
import { holdRemaining } from "@/lib/fun";
import { useToast } from "@/components/Toast";

type Props = {
  workspaceId: string;
  /** Called with the uploaded file's details so the page can save it (a server action). */
  onUploaded: (file: { id: string; path: string; name: string; type: string; size: number }) => Promise<string | null>;
  label?: string;
  maxSide?: number;
  /** Lets the person paste an image from the clipboard (Ctrl+V or ⌘V) anywhere on the page. Use on one uploader per page. */
  allowPaste?: boolean;
};

export function ImageUpload({ workspaceId, onUploaded, label = "Add image", maxSide = 1600, allowPaste = false }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("Getting your photo ready…");
  const [message, setMessage] = useState<string | null>(null);

  const latest = useRef<(f: File | undefined) => Promise<void>>(async () => {});
  async function pick(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!file.type.startsWith("image/")) return setMessage("Choose a photo (JPEG, PNG, WebP or HEIC).");
    setBusy(true);
    const startedAt = Date.now();
    setStage("Getting your photo ready…");
    try {
      const small = await shrink(file, maxSide);
      const body: Blob = small ?? file;
      const type = small ? "image/jpeg" : file.type;
      const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
      const name = small ? `${baseName}.jpg` : file.name;
      if (body.size > MAX_FILE_BYTES) return setMessage("That photo is larger than 25 MB.");
      const id = crypto.randomUUID();
      const path = storagePath(workspaceId, id, name);
      const supabase = createBrowserSupabase();
      setStage("Uploading your photo…");
      const up = await supabase.storage.from("workspace-files").upload(path, body, { contentType: type, upsert: false });
      if (up.error) return setMessage("The upload did not work. Check your connection and try again.");
      setStage("Saving it…");
      const problem = await onUploaded({ id, path, name, type, size: body.size });
      if (problem) setMessage(problem); else toast("Photo saved");
    } catch {
      setMessage("The upload did not work. Try again.");
    } finally {
      // a very quick upload still shows the animation long enough to see
      const wait = holdRemaining(startedAt, Date.now());
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  latest.current = pick;
  useEffect(() => {
    if (!allowPaste) return;
    function onPaste(e: ClipboardEvent) {
      const t = e.target as HTMLElement | null;
      // leave normal pasting into text boxes alone
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === "file" && i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      void latest.current(file);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [allowPaste]);

  return (
    <div className="imgup">
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : label}</button>
      {allowPaste && !busy && <span className="muted small"> or paste an image (Ctrl+V / ⌘V)</span>}
      {busy && <FunLoader kind="upload" label={stage} compact />}
      {message && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{message}</p>}
    </div>
  );
}
