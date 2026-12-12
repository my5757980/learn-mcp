// A task's handle: the run's Workflow instance ID, `<orgId>-<runId>` (specs/step-14-tasks/research.md
// R5). The run ID is crypto.randomUUID(), 122 random bits, so a handle can't be guessed or listed.
// The company always comes from the verified token: a handle counts only when it is exactly the
// caller's company's prefix and a run ID, and that is checked here, before any query, so another
// company's handle never reaches a database.

import { reportInstanceId } from "../reports/params";

/** A run ID as crypto.randomUUID() makes it: lowercase, so the handle is exactly the instance ID. */
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The handle of a company's run: the same name as its Workflow instance. */
export function taskHandle(orgId: string, runId: string): string {
  return reportInstanceId(orgId, runId);
}

/** The run ID a handle names in the caller's company, or null for any other handle. */
export function runIdFor(handle: unknown, orgId: string): string | null {
  if (typeof handle !== "string" || handle.length > 100) return null;
  const prefix = `${orgId}-`;
  if (!handle.startsWith(prefix)) return null;
  const runId = handle.slice(prefix.length);
  return RUN_ID.test(runId) ? runId : null;
}
