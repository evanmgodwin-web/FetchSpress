"use client";

import { useRef, useState } from "react";
import { MAX_FILE_BYTES, storagePath } from "@/lib/files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { shrink } from "@/lib/shrink";

type Props = {
  workspaceId: string;
  /** Called with the uploaded file's details so the page can save it (a server action). */
  onUploaded: (file: { id: string; path: string; name: string; type: string; size: number }) => Promise<string | null>;
  label?: string;
  maxSide?: number;
};

export function ImageUpload({ workspaceId, onUploaded, label = "Add image", maxSide = 1600 }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!file.type.startsWith("image/")) return setMessage("Choose a photo (JPEG, PNG, WebP or HEIC).");
    setBusy(true);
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
      const up = await supabase.storage.from("workspace-files").upload(path, body, { contentType: type, upsert: false });
      if (up.error) return setMessage("The upload did not work. Check your connection and try again.");
      const problem = await onUploaded({ id, path, name, type, size: body.size });
      if (problem) setMessage(problem);
    } catch {
      setMessage("The upload did not work. Try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="imgup">
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : label}</button>
      {message && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{message}</p>}
    </div>
  );
}
