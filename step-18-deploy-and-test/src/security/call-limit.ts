// Step 16: the call limit (spec.md US5, FR-007). Step 11's change limit (src/tools/write-limit.ts) counts
// the changes a person makes, in their own Durable Object. Reads had no limit, and some of them cost real
// money (answer_business_question and the search tools call Workers AI). This limit counts every tool
// call, read or write, with Cloudflare's rate limiting binding (CALL_LIMIT in cloudflare.config.ts: 120 calls in
// 60 seconds per key, in each Cloudflare location). The key is the person in their company, so one person
// can't use up another's calls, and a person's calls in one company don't count in another.

import { env } from "cloudflare:workers";
import { type TenantContext, tenantKey } from "../tenant";
import { errorResult } from "../tools/results";

/** The limit in cloudflare.config.ts, for the refusal's words. */
export const MAX_CALLS_PER_MINUTE = 120;

/** What the refusal says. Nothing ran, so nothing changed. */
export const TOO_MANY_CALLS =
  `Too many calls: you can make ${MAX_CALLS_PER_MINUTE} tool calls a minute. Nothing was done. Wait a minute, then try again.`;

/** The rate limiting key: the person in their company, built with the tenant helper. */
export function callLimitKey(ctx: Pick<TenantContext, "orgId" | "userId">): string {
  return tenantKey(ctx, "user", ctx.userId, "calls");
}

/**
 * Counts one call. Returns undefined when it may go ahead, or the answer that refuses it. Like the change
 * limit, it fails closed: a limiter that can't be reached refuses, because a limit that lets everything
 * through when it is unsure protects nothing.
 */
export async function refuseOverCallLimit(ctx: TenantContext, tool: string, limiter: RateLimit = env.CALL_LIMIT) {
  try {
    const { success } = await limiter.limit({ key: callLimitKey(ctx) });
    return success ? undefined : errorResult(TOO_MANY_CALLS);
  } catch (error) {
    console.error(
      JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "call_limit_unreachable", tool, error: error instanceof Error ? error.name : typeof error }),
    );
    return errorResult(`The call limit couldn't be checked just now, so ${tool} didn't run. Try again in a few seconds.`);
  }
}
