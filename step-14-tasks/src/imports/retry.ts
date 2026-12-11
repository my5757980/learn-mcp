// What a batch that failed does next (specs/step-12-queues/research.md R10). Pure: no I/O, so it is
// tested on its own.

import { TenantSetupError } from "../tenancy/router";

/** The waits before the second, third and fourth tries: 30 seconds, 2 minutes, then 5 minutes. */
export const RETRY_DELAYS_SECONDS = [30, 120, 300] as const;

/**
 * The wait before a message is tried again, after its `attempts`-th try failed. Cloudflare counts
 * a message's first delivery as attempt 1. Without a wait, a database that is down for a minute
 * would use all four tries in a second.
 */
export function retryDelay(attempts: number): number {
  const index = Math.min(Math.max(Math.trunc(attempts), 1), RETRY_DELAYS_SECONDS.length) - 1;
  return RETRY_DELAYS_SECONDS[index];
}

/**
 * Whether trying a failed message again may help. It may for every error but one: the company's
 * database didn't answer (DatabaseUnavailableError, or Postgres's 40001 serialization, 40P01
 * deadlock, 55P03 lock not available, 57014 cancelled, 53300 too many connections and 08…
 * connection codes), D1 or the tier lookup failed, or an error no one expected, which the
 * dead-letter queue ends after four tries if it never passes. Nothing of a failed batch was saved,
 * and a batch tried again skips the rows already recorded, so a retry can't double an order.
 *
 * The one that can't pass is a tier naming a database this Worker has no binding for: it fails the
 * same way every time. A problem in a row or in the person's rights isn't an error here at all: the
 * batch records it and is acknowledged.
 */
export function mayPass(error: unknown): boolean {
  return !(error instanceof TenantSetupError);
}
