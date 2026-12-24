/** The Important flag from the note editor. Empty when the form did not offer it, so nothing else clears it; an empty note is never important. */
export const importance = (form: FormData, notes: string | null): { notes_important?: boolean } =>
  form.get("flag_form") === "1" ? { notes_important: !!notes && form.get("notes_important") === "on" } : {};
