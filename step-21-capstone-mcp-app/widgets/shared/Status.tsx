/** News, a refusal or a success, in words. The colour only repeats what the words say. */
export interface Line {
  message: string;
  tone: "info" | "error" | "success";
}

/**
 * A screen's status line. It is always on the page, empty or not, so a screen reader announces each new message
 * without moving the focus.
 */
export function Status({ line }: { line: Line | undefined }) {
  return (
    <p className={`status status-${line?.tone ?? "info"}`} role="status" aria-live="polite">
      {line?.message}
    </p>
  );
}
