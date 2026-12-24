"use client";

import { useState } from "react";
import { DOCUMENT_TYPES, DOC_ACCEPT, MAX_FILE_BYTES, docMimeType, storagePath } from "@/lib/files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { FileDrop } from "@/components/FileDrop";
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
  const [docType, setDocType] = useState<string>("invoice");
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("Uploading your file…");
  const [message, setMessage] = useState<string | null>(null);

  /** Uploads one file; gives back what went wrong, or null. */
  async function upload(file: File): Promise<string | null> {
    const type = docMimeType(file.name, file.type);
    if (!type) return `${file.name} is not a supported file type. Use a PDF, image, spreadsheet (xlsx or csv), Word file or text file.`;
    if (file.size > MAX_FILE_BYTES) return `${file.name} is larger than 25 MB.`;
    const id = crypto.randomUUID();
    const path = storagePath(workspaceId, id, file.name);
    try {
      const supabase = createBrowserSupabase();
      const up = await supabase.storage.from("workspace-files").upload(path, file, { contentType: type, upsert: false });
      if (up.error) return `${file.name} did not upload. Check your connection and try again.`;
      setStage("Saving it…");
      return await onUploaded(withType ? docType : "", { id, path, name: file.name, type, size: file.size });
    } catch {
      return `${file.name} did not upload. Try again.`;
    }
  }

  async function add(files: File[]) {
    setMessage(null);
    setBusy(true);
    const startedAt = Date.now();
    let added = 0;
    const problems: string[] = [];
    for (const [n, file] of files.entries()) {
      setStage(files.length > 1 ? `Uploading file ${n + 1} of ${files.length}…` : "Uploading your file…");
      const problem = await upload(file);
      if (problem) problems.push(problem); else added++;
    }
    if (problems.length) setMessage(problems.join(" "));
    if (added) toast(added === 1 ? "File added" : `${added} files added`);
    // a very quick upload still shows the animation long enough to see
    const wait = holdRemaining(startedAt, Date.now());
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    setBusy(false);
  }

  return (
    <div className="docup">
      {withType && <label className="field">
        <span>Kind of document</span>
        <select value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy}>
          {DOCUMENT_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </label>}
      <FileDrop accept={DOC_ACCEPT} disabled={busy} label={busy ? "Uploading…" : buttonLabel} hint="PDF, image, spreadsheet, Word or text file, up to 25 MB." onFiles={add} />
      {busy && <FunLoader kind="upload" label={stage} compact />}
      {message && <p className="alert" role="alert" style={{ margin: "8px 0 0" }}>{message}</p>}
    </div>
  );
}
