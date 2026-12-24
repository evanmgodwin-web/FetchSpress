import Link from "next/link";
import { Chip } from "@/components/Chip";
import { InlineEdit } from "@/components/InlineEdit";
import { NotesEditor } from "@/components/NotesEditor";
import { PageSection } from "@/components/PageSection";
import { noteParts } from "@/lib/noteRefs";

type Props = {
  kind: "order" | "supplier" | "product";
  notes: string | null; important: boolean; canFlag: boolean;
  /** Order number to order id, for the numbers the note mentions. */
  links: Record<string, string>;
  /** The save action's registry key and hidden fields. */
  action: string; hidden: Record<string, string>;
  canEdit?: boolean;
  /** The order being shown, left out of the picker. */
  selfId?: string;
};

/** The Notes section of a record page (decision 289), the same on orders, suppliers and products. */
export function NotesSection({ kind, notes, important, canFlag, links, action, hidden, canEdit = true, selfId }: Props) {
  return (
    <PageSection kind={kind} id="notes" anchor="sec-notes" heading="Notes" summary={important ? "Important" : notes ? "1 note" : "None"}>
      <dl className="kv ie-kv one">
        <InlineEdit label="Notes" hideLabel action={action} success="Notes saved" hidden={hidden} canEdit={canEdit}
          field={<NotesEditor defaultValue={notes ?? ""} important={important} canFlag={canFlag} selfId={selfId} />}>
          {notes ? (
            <>
              {important && <div className="notechip"><Chip tone="bad">Important</Chip></div>}
              <span className="notetext">{noteParts(notes, links).map((p, i) => (p.orderId ? <Link key={i} href={`/orders/${p.orderId}`}>{p.text}</Link> : p.text))}</span>
            </>
          ) : <span className="muted">{canEdit ? "No notes yet. Use the pencil to add one." : "Notes are not available yet."}</span>}
        </InlineEdit>
      </dl>
    </PageSection>
  );
}
