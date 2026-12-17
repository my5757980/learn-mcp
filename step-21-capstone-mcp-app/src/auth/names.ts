// The names of the people on a company's rows, for showing. A history that was read, or a change that was saved, must
// not fail because the names couldn't be looked up, so then they are left out and the failure is logged.

import type { TenantContext } from "../tenant";
import { companyName, memberNames } from "./companies";

/** What stands for a name that couldn't be looked up just now. */
export const NAME_UNKNOWN = "someone here";

/** What stands for the company's own name when it couldn't be looked up. */
const COMPANY_UNKNOWN = "our company";

type Caller = Pick<TenantContext, "orgId" | "requestId">;

/** A function from a person's ID to their name: "a former member" for someone who left. */
export async function namesFor(db: D1Database, ctx: Caller, userIds: Iterable<string>): Promise<(userId: string) => string> {
  try {
    return await memberNames(db, ctx.orgId, userIds);
  } catch (error) {
    logFailure(ctx, "people", error);
    return () => NAME_UNKNOWN;
  }
}

/** The company's name, or plain words for it when it couldn't be looked up. */
export async function nameOfCompany(db: D1Database, ctx: Caller): Promise<string> {
  try {
    return (await companyName(db, ctx.orgId)) ?? COMPANY_UNKNOWN;
  } catch (error) {
    logFailure(ctx, "company", error);
    return COMPANY_UNKNOWN;
  }
}

function logFailure(ctx: Caller, whose: "people" | "company", error: unknown): void {
  console.error(
    JSON.stringify({
      event: "names.lookup_failed",
      org: ctx.orgId,
      request: ctx.requestId,
      whose,
      kind: error instanceof Error ? error.name : typeof error,
    }),
  );
}
