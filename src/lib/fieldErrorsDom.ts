/**
 * Shows problems on the fields of a form (decision 107): the field is marked, its message sits right under it, the first
 * problem field is scrolled to and focused, and a field's message goes away as soon as the person edits that field.
 * Works on any form without changes to its markup: fields are found by name (or by data-field for a group of inputs).
 * Returns the messages that had no field to sit on, so the caller can show them some other way.
 */
const MARK = "data-ferr";

export function clearFieldErrors(form: HTMLElement): void {
  form.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
  form.querySelectorAll<HTMLElement>(".invalid").forEach((n) => { n.classList.remove("invalid"); n.removeAttribute("aria-invalid"); n.removeAttribute("aria-describedby"); });
}

function findField(form: HTMLElement, name: string): HTMLElement | null {
  const esc = (window.CSS && CSS.escape) ? CSS.escape(name) : name.replace(/"/g, '\\"');
  const el = form.querySelector<HTMLElement>(`[data-field="${esc}"]`) ?? form.querySelector<HTMLElement>(`[name="${esc}"]`);
  if (!el || (el instanceof HTMLInputElement && el.type === "hidden")) return null;
  return el;
}

export function showFieldErrors(form: HTMLElement, fields: Record<string, string>): string[] {
  clearFieldErrors(form);
  const unmatched: string[] = [];
  let first: HTMLElement | null = null;
  let n = 0;
  for (const [name, message] of Object.entries(fields)) {
    const el = findField(form, name);
    if (!el) { unmatched.push(message); continue; }
    const id = `ferr-${Date.now().toString(36)}-${n++}`;
    const note = document.createElement("span");
    note.className = "ferr"; note.setAttribute(MARK, ""); note.id = id; note.setAttribute("role", "alert"); note.textContent = message;
    // A message goes inside its label; inputs grouped in a fieldset (the three sizes) get their messages underneath the whole group,
    // the same message only once; anything else gets it right after the input.
    const host = el.closest("label");
    const group = host ? null : el.closest("fieldset");
    if (host) host.appendChild(note);
    else if (group) {
      note.classList.add("wide");
      const dup = Array.from(group.querySelectorAll(`[${MARK}]`)).some((x) => x.textContent === message);
      if (dup) note.remove(); else group.appendChild(note);
    } else el.insertAdjacentElement("afterend", note);
    el.classList.add("invalid"); el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", id);
    const gone = () => { note.remove(); el.classList.remove("invalid"); el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby"); };
    el.addEventListener("input", gone, { once: true });
    el.addEventListener("change", gone, { once: true });
    if (!first) first = el;
  }
  if (first) { first.scrollIntoView({ block: "center", behavior: "smooth" }); try { first.focus({ preventScroll: true }); } catch { /* not focusable */ } }
  return unmatched;
}
