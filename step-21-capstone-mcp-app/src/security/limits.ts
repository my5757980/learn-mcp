// The two limits every tool call passes first: how many calls, and how many changes, a person may make in a
// minute. Both use Cloudflare's rate limiting binding (cloudflare.config.ts), with the person in their company
// as the key, so one person can't use up another's calls, and a person's calls in one company don't count in
// another. The binding counts in each Cloudflare location on its own and may let a few more through: it stops a
// runaway loop or a script, it isn't an exact quota.

import { env } from "cloudflare:workers";
import { MAX_CALLS_PER_MINUTE, MAX_CHANGES_PER_MINUTE } from "../shared/call-limits";
import { type TenantContext, tenantKey } from "../tenant";
import { errorResult } from "../tools/results";
import { changesSomething } from "./scopes";

/** What the refusals say. Nothing ran, so nothing changed. */
export const TOO_MANY_CALLS = `Too many calls: you can make ${MAX_CALLS_PER_MINUTE} tool calls a minute. Nothing was done. Wait a minute, then try again.`;
export const TOO_MANY_CHANGES =
  `Too many changes: you can make ${MAX_CHANGES_PER_MINUTE} changes a minute. Nothing was changed. Wait a minute, then try again. ` +
  "Several products can go in one call.";

/** The two counters. The tests pass their own. */
export interface Limiters {
  calls: RateLimit;
  changes: RateLimit;
}

/**
 * Counts one call of `tool`, and one change when the tool changes something. Returns undefined when it may go
 * ahead, or the answer that refuses it. A limiter that can't be reached refuses too: a limit that lets
 * everything through when it is unsure protects nothing.
 */
export async function refuseOverLimits(
  ctx: TenantContext,
  tool: string,
  limiters: Limiters = { calls: env.CALL_LIMIT, changes: env.CHANGE_LIMIT },
) {
  try {
    const call = await limiters.calls.limit({ key: tenantKey(ctx, "user", ctx.userId, "calls") });
    if (!call.success) return errorResult(TOO_MANY_CALLS);
    if (!changesSomething(tool)) return undefined;
    const change = await limiters.changes.limit({ key: tenantKey(ctx, "user", ctx.userId, "changes") });
    return change.success ? undefined : errorResult(TOO_MANY_CHANGES);
  } catch (error) {
    console.error(
      JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "limits.unreachable", tool, error: error instanceof Error ? error.name : typeof error }),
    );
    return errorResult(`The call limit couldn't be checked just now, so ${tool} didn't run. Try again in a few seconds.`);
  }
}
