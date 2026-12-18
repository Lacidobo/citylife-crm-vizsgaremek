import { canEditHistoryNote, MAX_HISTORY_NOTE_LENGTH } from "@crm/domain";
import { useMutation } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCrmAction } from "../api/crm";
import type { LeadNote } from "../api/types";
import { dateTime, noteKindLabel } from "../lib/format";

export function HistoryNote({
  note,
  viewerId,
  manageWorkspace = false,
}: {
  note: LeadNote;
  viewerId: string;
  manageWorkspace?: boolean;
}) {
  const action = useCrmAction();
  return (
    <HistoryEntry
      note={note}
      viewerId={viewerId}
      manageWorkspace={manageWorkspace}
      save={(body, original, editedAt) =>
        action.mutateAsync({
          action: "edit_note",
          leadId: note.leadId,
          noteId: note.id,
          body,
          expectedBody: original,
          expectedEditedAt: editedAt,
        })
      }
    />
  );
}
type Entry = Pick<
  LeadNote,
  "id" | "actorId" | "actorName" | "origin" | "body" | "createdAt" | "editedAt"
> & { kind?: string };
export function HistoryEntry({
  note,
  viewerId,
  save,
  showEditLabel = false,
  manageWorkspace = false,
}: {
  note: Entry;
  showEditLabel?: boolean;
  manageWorkspace?: boolean;
  viewerId: string;
  save: (body: string, original: string, editedAt: string) => Promise<unknown>;
}) {
  const action = useMutation({
    mutationFn: ({
      body,
      original,
      editedAt,
    }: {
      body: string;
      original: string;
      editedAt: string;
    }) => save(body, original, editedAt),
  });
  const [draft, setDraft] = useState<{ body: string; original: string; editedAt: string } | null>(
    null,
  );
  const input = useRef<HTMLTextAreaElement>(null);
  const editable =
    canEditHistoryNote(note, viewerId) || (manageWorkspace && note.origin === "manual");
  const editing = editable && draft;
  const isEditing = !!editing;
  useEffect(() => {
    if (isEditing) input.current?.focus();
  }, [isEditing]);
  return (
    <li>
      <div className="row-wrap">
        <span className="chip chip-neutral">{noteKindLabel(note.kind ?? "note")}</span>
        <b>{note.actorName}</b>
        <small>{dateTime(note.createdAt)}</small>
        {note.editedAt ? (
          <small className="muted">Szerkesztve: {dateTime(note.editedAt)}</small>
        ) : null}
        {editable && !editing ? (
          <button
            type="button"
            className={`btn btn-ghost btn-sm${showEditLabel ? "" : " btn-icon"}`}
            aria-label="Bejegyzés szerkesztése"
            title="Bejegyzés szerkesztése"
            onClick={() => {
              action.reset();
              setDraft({ body: note.body, original: note.body, editedAt: note.editedAt });
            }}
          >
            <Pencil size={15} />
            {showEditLabel ? " Szerkesztés" : null}
          </button>
        ) : null}
      </div>
      {editable && draft ? (
        <form
          className="stack"
          aria-label="Bejegyzés szerkesztése"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.body.trim() || action.isPending) return;
            action.mutate(
              { body: draft.body, original: draft.original, editedAt: draft.editedAt },
              { onSuccess: () => setDraft(null) },
            );
          }}
        >
          <label className="sr-only" htmlFor={`history-note-${note.id}`}>
            Bejegyzés szövege
          </label>
          <textarea
            ref={input}
            id={`history-note-${note.id}`}
            className="textarea"
            value={draft.body}
            maxLength={MAX_HISTORY_NOTE_LENGTH}
            disabled={action.isPending}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
          />
          {action.isError ? (
            <p role="alert" className="field-error">
              {action.error.message}
            </p>
          ) : null}
          <div className="row-wrap">
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={action.isPending || !draft.body.trim()}
            >
              Mentés
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={action.isPending}
              onClick={() => {
                setDraft(null);
                action.reset();
              }}
            >
              Mégse
            </button>
          </div>
        </form>
      ) : (
        <p>{note.body}</p>
      )}
    </li>
  );
}
