// Step 20: the plan, read again at run time (AGENTS.md, "Authority at run time"; plan.md, decision 10).
//
// A report and an import go on long after the request that started them, and the company may have
// cancelled its plan meanwhile. So each run keeps the plan it began on, and every run-time check that
// reads the person's role again reads the company's plan again too, from Neon. If the company's plan is a
// smaller one now, the work stops there and records why, instead of finishing on a plan the company no
// longer has. Moving to a bigger plan, or staying, changes nothing.

import { type SharedDatabaseEnv, withSharedDatabase } from "../tenancy/router";
import { PLAN_IDS, type PlanId, readCompanyPlan } from "./store";

/** Why work stopped, in the words of the report's other reasons (src/reports/authority.ts). */
export const SMALLER_PLAN = "the company moved to a smaller plan after it started";

/** Reads the company's plan as it is now. */
export type PlanReader = () => Promise<PlanId>;

/** The reader for one company's work: its plan is in the shared database, whatever tier its rows are on. */
export function planReader(env: SharedDatabaseEnv, scope: { orgId: string; requestId: string }): PlanReader {
  return async () => (await withSharedDatabase(scope, env, readCompanyPlan)).plan.id;
}

/** Whether the company's plan is smaller now than the one the work began on. */
export async function planShrank(startedOn: PlanId, readPlan: PlanReader): Promise<boolean> {
  return PLAN_IDS.indexOf(await readPlan()) < PLAN_IDS.indexOf(startedOn);
}
