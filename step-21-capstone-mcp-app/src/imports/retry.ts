// How often a piece of an import is tried. cloudflare.config.ts takes MAX_RETRIES for the queues, so this file imports
// nothing.

/** Tries after the first one. After the last, the piece goes to the dead-letter queue. */
export const MAX_RETRIES = 3;

/** The waits before the second, third and fourth try: half a minute, two minutes, five minutes. */
const DELAYS_SECONDS = [30, 120, 300] as const;

/**
 * How long to wait after the `attempts`-th try failed; Cloudflare counts the first delivery as 1. Without a wait, a
 * database that is away for a minute would use up every try in a second.
 */
export function retryDelay(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), DELAYS_SECONDS.length) - 1;
  return DELAYS_SECONDS[index]!;
}
