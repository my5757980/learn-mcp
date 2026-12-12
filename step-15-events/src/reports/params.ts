// What a run carries, the approval event, the instance ID and the year rule
// (specs/step-13-cloudflare-workflows/research.md R3, R4, R12; step 14: the period,
// specs/step-14-tasks/data-model.md and research R8).
import { z } from "zod";
import { ID_PATTERN } from "../tenant";
import { MONTH_PATTERN, isWellFormed } from "./period";

/**
 * The tenant envelope, the run ID and the period: no role, no token, nothing else (FR-006; step 14's
 * FR-020). The period is checked by the rules that never change later, so a run read after its month
 * ended still parses; the current month is checked when the report starts.
 */
export const ReportParams = z.strictObject({
  envelope: z.strictObject({
    orgId: z.string().regex(ID_PATTERN),
    userId: z.string().regex(ID_PATTERN),
    // 1 to 64 characters, none of them a control character.
    requestId: z.string().min(1).max(64).refine((value) => !/[\x00-\x1f\x7f]/.test(value)),
  }),
  runId: z.uuid(),
  period: z
    .strictObject({ start: z.string().regex(MONTH_PATTERN), end: z.string().regex(MONTH_PATTERN) })
    .refine(isWellFormed, "The period must be whole months from 2000-01, the end not before the start, at most 24 months."),
});
export type ReportParams = z.infer<typeof ReportParams>;

/** The approval event's payload: who approved, nothing more. */
export const ApprovalEvent = z.strictObject({ approverId: z.string().regex(ID_PATTERN) });
export type ApprovalEvent = z.infer<typeof ApprovalEvent>;

/** The instance ID: the company first, then the run. Refused rather than cut past 100 characters. */
export function reportInstanceId(orgId: string, runId: string): string {
  const id = `${orgId}-${runId}`;
  if (id.length > 100) throw new Error("A Workflow instance ID can be at most 100 characters.");
  return id;
}

/** 2000 to the current year in UTC; none given means the current year (FR-004). */
export function reportYear(year: number | undefined, now = new Date()): { ok: true; year: number } | { ok: false; message: string } {
  const current = now.getUTCFullYear();
  const chosen = year ?? current;
  if (chosen < 2000 || chosen > current) return { ok: false, message: `year must be from 2000 to ${current}.` };
  return { ok: true, year: chosen };
}
