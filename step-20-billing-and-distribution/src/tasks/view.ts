// Step 14: a task is a view of one run, never stored (specs/step-14-tasks/data-model.md "A task";
// research R7 for the status, R9 for the question, R12 for the result). Pure: the run, its saved report, the company's
// currency and, for a run still in progress, how its instance is doing go in; the task comes out.
// The run in Neon is the record, so a task reads the same from any copy of the server, for as long as
// the run exists.

import { type Period, monthCount, periodText } from "../reports/period";
import type { RunRecord } from "../reports/store";
import { type Report, summarize } from "../reports/totals";
import type { Currency } from "../tenancy/settings";
import { summaryText, when } from "../tools/get-report-status";
import { type ConfirmRequest, confirmRequest } from "./answer";
import { taskHandle } from "./handle";
import { CONFIRM_KEY, JOB_STOPPED, POLL_INTERVAL_MS } from "./names";

/** A task's status, as the extension names them. */
export type TaskStatus = "working" | "input_required" | "completed" | "failed" | "cancelled";

/**
 * How a run's instance is doing: its status, or "gone" when the engine no longer knows it. Asked only
 * while the run is in progress; null when it wasn't asked.
 */
export type InstanceState = InstanceStatus["status"] | "gone" | null;

/** A completed task's result: what the tool call would have returned (research R12). */
export type TaskResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: true;
};

/** A task, as tasks/get answers with it. */
export type Task = {
  taskId: string;
  status: TaskStatus;
  statusMessage: string;
  createdAt: string;
  lastUpdatedAt: string;
  ttlMs: null;
  pollIntervalMs: number;
  /** The question, while the run waits for its starter's answer (research R9). */
  inputRequests?: Record<string, ConfirmRequest>;
  result?: TaskResult;
  error?: { code: number; message: string };
};

/** What a task is made from. */
export type TaskSource = {
  orgId: string;
  run: RunRecord;
  /** The saved report, once the run has one. */
  report: Report | null;
  currency: Currency;
  instance: InstanceState;
};

/** The JSON-RPC code of a job that stopped without recording why (research R7). */
const INTERNAL_ERROR = -32603;

/** What a run waiting for its starter's answer is doing once the answer is recorded. */
const TAKING_ANSWER = "taking the answer";

/** An instance that ended without the run recording why: errored, terminated, or no longer there. */
const STOPPED = new Set<InstanceState>(["errored", "terminated", "gone"]);

/** The task for one run (research R7's table). */
export function taskView({ orgId, run, report, currency, instance }: TaskSource): Task {
  const common = {
    taskId: taskHandle(orgId, run.run_id),
    createdAt: run.created_at.toISOString(),
    lastUpdatedAt: run.updated_at.toISOString(),
    ttlMs: null,
    pollIntervalMs: POLL_INTERVAL_MS,
  };
  switch (run.state) {
    // Still on its way: the record can't say the job stopped, so its instance is asked.
    case "building":
    case "awaiting_confirmation":
      if (STOPPED.has(instance)) {
        return { ...common, status: "failed", statusMessage: JOB_STOPPED, error: { code: INTERNAL_ERROR, message: JOB_STOPPED } };
      }
      if (run.state === "awaiting_confirmation") return waitingView(common, run);
      return { ...common, status: "working", statusMessage: run.step };
    // The report is saved. What happens to it next (approval, publishing, refusal, expiry) doesn't
    // change the task's result: get_report_status shows that.
    case "waiting":
    case "approved":
    case "published":
    case "refused":
    case "expired":
      if (report === null) throw new Error(`A ${run.state} run must have its report.`);
      return { ...common, status: "completed", statusMessage: "report saved", result: reportResult(orgId, run, report, currency) };
    // A recorded failure is a tool error, whose words say what to do next; `failed` is kept for a
    // protocol error (the extension's rule).
    case "failed":
      return {
        ...common,
        status: "completed",
        statusMessage: "report failed",
        result: { content: [{ type: "text", text: run.error ?? JOB_STOPPED }], isError: true },
      };
    case "cancelled":
      return { ...common, status: "cancelled", statusMessage: run.cancel_reason ?? "cancelled" };
  }
}

/**
 * A run waiting for its starter's answer: the question, with the deadline, until an answer is
 * recorded; then working, while the job takes it (research R7, R9).
 */
function waitingView(common: Pick<Task, "taskId" | "createdAt" | "lastUpdatedAt" | "ttlMs" | "pollIntervalMs">, run: RunRecord): Task {
  if (run.answer !== null) return { ...common, status: "working", statusMessage: TAKING_ANSWER };
  return {
    ...common,
    status: "input_required",
    statusMessage: run.answer_by === null ? run.step : `${run.step}, until ${when(run.answer_by)}`,
    inputRequests: { [CONFIRM_KEY]: confirmRequest({ start: run.period_start, end: run.period_end }, run.orders_to_read ?? 0) },
  };
}

/**
 * The completed result: the period, step 13's summary sentence and the approval note as text, and the
 * report as structured content, as get_report_status gives its summary (research R12). It is built
 * only from the saved report and the run's fixed fields, so it never changes once saved.
 */
export function reportResult(orgId: string, run: RunRecord, report: Report, currency: Currency): TaskResult {
  const period: Period = { start: run.period_start, end: run.period_end };
  const months = monthCount(period);
  const text =
    `Sales report for ${periodText(period)} (${months} ${months === 1 ? "month" : "months"}): ` +
    `${summaryText(report, period, currency)} An admin's approval publishes it (approve_report).`;
  return {
    content: [{ type: "text", text }],
    structuredContent: {
      run_id: run.run_id,
      task_id: taskHandle(orgId, run.run_id),
      period: { start: period.start, end: period.end, months },
      currency,
      summary: summarize(report),
    },
  };
}
