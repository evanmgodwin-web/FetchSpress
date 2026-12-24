"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";

/**
 * Add documents by dragging them in or with the file browser (decision 279; registered in docs/Design-System.md). The caller checks
 * each file's type and size, so a dropped file and a browsed one follow the same rules.
 */
export function FileDrop({ accept, label, hint, disabled, onFiles }: { accept: string; label: ReactNode; hint: ReactNode; disabled?: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  const give = (list: FileList | null | undefined) => {
    const files = Array.from(list ?? []);
    if (input.current) input.current.value = ""; // the same file can be chosen again
    if (files.length && !disabled) onFiles(files);
  };

  return (
    <div className={`filedrop${over ? " over" : ""}`}
      onDragOver={(e) => { if (!carriesFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = disabled ? "none" : "copy"; setOver(!disabled); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!carriesFiles(e)) return; e.preventDefault(); setOver(false); give(e.dataTransfer.files); }}>
      <input ref={input} type="file" accept={accept} multiple hidden onChange={(e) => give(e.target.files)} />
      <div className="fdrow">
        <button type="button" disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
        <span className="muted small fdor">{over ? "Drop to add" : "or drag files here"}</span>
      </div>
      <p className="muted small">{hint}</p>
    </div>
  );
}
