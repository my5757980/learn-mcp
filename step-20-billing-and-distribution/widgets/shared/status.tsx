import type { Tone } from "./tone";

export type { Tone };

/**
 * The screen's one status line (research R11). It is always on the page, so screen readers announce
 * each new message (loading, a refusal, a saved order) without moving the focus.
 */
export function Status({ message, tone = "info" }: { message: string; tone?: Tone }) {
  return (
    <p className={`status status-${tone}`} role="status" aria-live="polite">
      {message}
    </p>
  );
}
