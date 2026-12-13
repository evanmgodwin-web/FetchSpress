"use client";

import { useState } from "react";

/** Remove with a confirmation step (decision 85). The stored file is kept; only the order's list entry goes. */
export function RemoveDocumentButton({ action, fileId, name }: { action: (formData: FormData) => void | Promise<void>; fileId: string; name: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="linkbtn" onClick={() => setAsking(true)} aria-label={`Remove ${name}`}>Remove</button>;
  return (
    <form action={action} className="row" style={{ gap: 8 }} onKeyDown={(e) => { if (e.key === "Escape") setAsking(false); }}>
      <input type="hidden" name="file_id" value={fileId} />
      <span className="small">Remove this document from the order?</span>
      <button type="submit" className="linkbtn">Yes, remove</button>
      <button type="button" className="linkbtn" onClick={() => setAsking(false)} autoFocus>Keep it</button>
    </form>
  );
}
