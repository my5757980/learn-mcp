/**
 * What the notes tools announce after they change the list of notes.
 *
 * The Worker's entry point (src/index.ts) connects this to its MCP handler's notify controls,
 * which tell clients holding an open subscriptions/listen stream that the resource list changed.
 * It is only a hint for listeners on that same handler, in the same running copy of the Worker
 * (research R1): a listener held by another copy hears nothing. That is fine, because every list
 * is read fresh from Workers KV, so a missed hint costs nothing.
 */
export interface NotesEvents {
  notesChanged(): void;
}

/**
 * Announces that the notes changed. A failure here must never fail the tool that saved or deleted
 * the note, so it is logged in one short line, with no request data, and never thrown on.
 */
export function announce(events: NotesEvents): void {
  try {
    events.notesChanged();
  } catch (error) {
    console.warn(`Could not announce a notes change: ${error instanceof Error ? error.name : "unknown error"}`);
  }
}
