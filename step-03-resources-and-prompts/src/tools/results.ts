// Error results shared by the notes tools. An error is returned as a normal result with
// isError: true, never thrown, so the model reads the message and can fix or retry its call.

/** A tool result that reports a problem the model can act on. */
export function errorResult(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

/** When no note has the ID. It names the ID and the next step, and covers KV's short delay. */
export function noteNotFound(id: string): string {
  return (
    `No note has the ID "${id}". Use list_notes to find the right note. ` +
    "A note saved in the last minute may not be visible yet."
  );
}

/** When Workers KV fails while reading or deleting. */
export const STORAGE_DOWN = "Notes storage did not respond. Try again in a moment.";

/** When Workers KV fails while saving: the note may or may not be saved, so check first. */
export const STORAGE_DOWN_ON_SAVE =
  "Notes storage did not respond, so the note may not be saved. Use list_notes to check before trying again.";
