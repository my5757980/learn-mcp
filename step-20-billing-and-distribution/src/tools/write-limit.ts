import { env } from "cloudflare:workers";
import { MAX_CHANGES } from "../state/limit";
import type { UserState } from "../state/user-state";
import { userState } from "../state/user-state-client";
import type { TenantContext } from "../tenant";
import { draftUnreachableResult } from "./draft-view";
import { errorResult } from "./results";

// Step 11: the change limit, checked first by every tool that changes something
// (specs/step-11-durable-objects/research.md R6; contracts/mcp-tools.md, "The limit"). Each write
// tool's handler starts with:
//
//   const refused = await refuseOverLimit(ctx, NAME);
//   if (refused) return refused;
//
// One visible line per tool, so a reader of any tool file sees the limit. It runs after the SDK's
// input check, so a malformed call is never counted, and before the role check and any database
// work, so a member calling an admin tool over and over is counted too.

/**
 * Takes one of the person's changes in their own object. Returns undefined when the change may go
 * ahead, or the answer that refuses it. The limit fails closed: if the object can't be reached,
 * the change is refused, because a limit that lets everything through when it is unsure protects
 * nothing.
 */
export async function refuseOverLimit(
  ctx: TenantContext,
  tool: string,
  namespace: DurableObjectNamespace<UserState> = env.USER_STATE,
) {
  let slot: Awaited<ReturnType<ReturnType<typeof userState>["takeWriteSlot"]>>;
  try {
    slot = await userState(ctx, namespace).takeWriteSlot();
  } catch (error) {
    return draftUnreachableResult(tool, ctx, error, "Your change limit couldn't be checked just now, so nothing was changed. Try again in a few seconds.");
  }
  if (slot.allowed) return undefined;
  const wait = slot.retryAfterSeconds === 1 ? "1 second" : `${slot.retryAfterSeconds} seconds`;
  return errorResult(
    `Too many changes: you can make ${MAX_CHANGES} changes a minute, and you have made ${MAX_CHANGES} in the last minute. ` +
      `Nothing was changed. Try again in ${wait}.`,
  );
}
