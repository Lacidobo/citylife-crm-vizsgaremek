export const MAX_HISTORY_NOTE_LENGTH = 20_000;

/** Sharing a customer never grants permission to rewrite another person's history. */
export function canEditHistoryNote(
  note: { actorId: string; origin: string },
  viewerId: string,
): boolean {
  return !!viewerId && note.actorId === viewerId && note.origin === "manual";
}
