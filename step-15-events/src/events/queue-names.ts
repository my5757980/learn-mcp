// The events queues and the relay's schedule (specs/step-15-events/contracts/event-delivery.md).
// wrangler.jsonc binds them to this Worker, and test/build/queue-config.test.ts and
// test/build/cron-config.test.ts fail if the two ever differ. A queue has one consumer, so the names
// carry the step's number, like the order-import queues.

/** The queue each new event's message goes to. Its consumer sends the event to every webhook. */
export const EVENTS_QUEUE = "learn-mcp-step-15-events";

/** Where a message goes after its last try. Its consumer sets the event aside. */
export const EVENTS_DLQ = "learn-mcp-step-15-events-dlq";

/** The retries after the first try: max_retries in wrangler.jsonc. */
export const EVENTS_MAX_RETRIES = 4;

/** Tries in all before an event is set aside, as its reason says. */
export const EVENTS_MAX_TRIES = EVENTS_MAX_RETRIES + 1;

/** The wait before each retry, in seconds, set by the code with retry({ delaySeconds }). */
export const RETRY_DELAYS_SECONDS = [30, 60, 120, 240] as const;

/**
 * The wait before the next try of a message that has had `attempts` tries (Cloudflare counts the
 * first as 1): 30 seconds after the first, then 60, 120 and 240.
 */
export function retryDelaySeconds(attempts: number): number {
  const index = Math.min(Math.max(Math.trunc(attempts), 1), RETRY_DELAYS_SECONDS.length) - 1;
  return RETRY_DELAYS_SECONDS[index] ?? RETRY_DELAYS_SECONDS[RETRY_DELAYS_SECONDS.length - 1];
}

/** The relay's schedule: minute 7 of every hour, in UTC. The only cron trigger. */
export const RELAY_CRON = "7 * * * *";
