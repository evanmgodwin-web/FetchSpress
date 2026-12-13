"use client";

import { useRef, useState } from "react";
import { DOCUMENT_TYPES, DOC_ACCEPT, MAX_FILE_BYTES, docMimeType, storagePath } from "@/lib/files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { FunLoader } from "@/components/FunLoader";
import { holdRemaining } from "@/lib/fun";
import { useToast } from "@/components/Toast";

type Props = {
  workspaceId: string;
  /** Saves the uploaded file against the order (a server action). */
  onUploaded: (documentType: string, file: { id: string; path: string; name: string; type: string; size: number }) => Promise<string | null>;
  /** Show the "Kind of document" picker (order documents). Without it the file is saved with no label (product attachments). */
  withType?: boolean;
  buttonLabel?: string;
};

export function DocumentUpload({ workspaceId, onUploaded, withType = true, buttonLabel = "Add document" }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState<string>("invoice");
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("Uploading your file…");
  const [message, setMessage] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    const type = docMimeType(file.name, file.type);
    if (!type) {
      if (input.current) input.current.value = "";
      return setMessage("That file type is not supported. Use a PDF, image, spreadsheet (xlsx or csv), Word file or text file.");
    }
    if (file.size > MAX_FILE_BYTES) {
      if (input.current) input.current.value = "";
      return setMessage("That file is larger than 25 MB.");
    }
    setBusy(true);
    const startedAt = Date.now();
    setStage("Uploading your file…");
    try {
      const id = crypto.randomUUID();
      const path = storagePath(workspaceId, id, file.name);
      const supabase = createBrowserSupabase();
      const up = await supabase.storage.from("workspace-files").upload(path, file, { contentType: type, upsert: false });
      if (up.error) return setMessage("The upload did not work. Check your connection and try again.");
      setStage("Saving it…");
      const problem = await onUploaded(withType ? docType : "", { id, path, name: file.name, type, size: file.size });
      if (problem) setMessage(problem); else toast("File added");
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

  return (
    <div className="docup">
      {withType && <label className="field">
        <span>Kind of document</span>
        <select value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy}>
          {DOCUMENT_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </label>}
      <input ref={input} type="file" accept={DOC_ACCEPT} hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : buttonLabel}</button>
      <p className="muted small" style={{ margin: "8px 0 0" }}>PDF, image, spreadsheet, Word or text file, up to 25 MB.</p>
      {busy && <FunLoader kind="upload" label={stage} compact />}
      {message && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{message}</p>}
    </div>
  );
}
