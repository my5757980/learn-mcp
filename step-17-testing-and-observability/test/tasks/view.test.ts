import { describe, expect, it } from "vitest";
import type { RunRecord } from "../../src/reports/store";
import { type Report, mergePages, summarize } from "../../src/reports/totals";
import { CONFIRM_KEY, JOB_STOPPED, POLL_INTERVAL_MS } from "../../src/tasks/names";
import { reportResult, taskView } from "../../src/tasks/view";

// Step 14: a task is a view of one run, never stored (specs/step-14-tasks/data-model.md "A task";
// research R7 for the status, R12 for the result). Pure, so every row of R7's table is checked here
// with made-up runs; test/tasks/lifecycle.test.ts follows real runs through tasks/get.

const ORG = "shared-view-test";
const RUN_ID = "6f1c0b52-7d0e-4b8e-9a51-2f6a1d9c4e17";
const TASK_ID = `${ORG}-${RUN_ID}`;
const CREATED = new Date("2026-12-11T09:00:00.000Z");
const UPDATED = new Date("2026-12-11T09:00:42.500Z");

/** A run as the store reads it: a 12-month period, building, with the times above. */
function runOf(change: Partial<RunRecord> = {}): RunRecord {
  return {
    run_id: RUN_ID,
    period_start: "2025-07",
    period_end: "2026-06",
    created_by: "person-1",
    state: "building",
    step: "reading orders, page 3 of 10",
    error: null,
    orders: null,
    units: null,
    revenue_cents: null,
    created_at: CREATED,
    approve_by: null,
    approved_at: null,
    refusal_reason: null,
    published_at: null,
    ended_at: null,
    orders_to_read: 4_600,
    pages_total: 10,
    pages_read: 3,
    asked_at: null,
    answer_by: null,
    answer: null,
    answered_at: null,
    cancelled_by: null,
    cancel_reason: null,
    updated_at: UPDATED,
    ...change,
  };
}

/** The saved report of the run above: three orders over two months, two products and two customers. */
const REPORT: Report = mergePages({ start: "2025-07", end: "2026-06" }, [
  {
    lastOrderId: 30,
    orders: 3,
    sums: [
      { kind: "month", key: "2025-07", label: "July 2025", orders: 1, units: 2, cents: 150_000 },
      { kind: "month", key: "2026-03", label: "March 2026", orders: 2, units: 5, cents: 1_095_000 },
      { kind: "product", key: "P-2", label: "Green tea, 100 bags", orders: 2, units: 4, cents: 1_000_000 },
      { kind: "product", key: "P-7", label: "Rusk \"Family\" pack", orders: 1, units: 3, cents: 245_000 },
      { kind: "customer", key: "12", label: "Bismillah Traders", orders: 2, units: 5, cents: 1_095_000 },
      { kind: "customer", key: "3", label: "Al-Noor Store", orders: 1, units: 2, cents: 150_000 },
    ],
  },
]);

/** What every task view shares. */
const COMMON = {
  taskId: TASK_ID,
  createdAt: "2026-12-11T09:00:00.000Z",
  lastUpdatedAt: "2026-12-11T09:00:42.500Z",
  ttlMs: null,
  pollIntervalMs: POLL_INTERVAL_MS,
};

describe("a task's status, from its run (research R7)", () => {
  it("shows a run building as working, with its step, while its instance runs", () => {
    for (const instance of ["queued", "running", "waiting", "paused"] as const) {
      expect(taskView({ orgId: ORG, run: runOf(), report: null, currency: "PKR", instance }), instance).toEqual({
        ...COMMON,
        status: "working",
        statusMessage: "reading orders, page 3 of 10",
      });
    }
  });

  it.each(["errored", "terminated", "gone"] as const)("shows a run building whose instance is %s as failed, with -32603", (instance) => {
    expect(taskView({ orgId: ORG, run: runOf(), report: null, currency: "PKR", instance })).toEqual({
      ...COMMON,
      status: "failed",
      statusMessage: JOB_STOPPED,
      error: { code: -32603, message: JOB_STOPPED },
    });
    expect(JOB_STOPPED).toBe("The report's job stopped before it finished. Start a new report.");
  });

  it("shows every state with a saved report as completed, with the same result", () => {
    const saved = { orders: 3, units: 7, revenue_cents: "1245000", approve_by: new Date("2026-12-18T09:01:00.000Z") };
    const states: Partial<RunRecord>[] = [
      { state: "waiting", step: "waiting for an admin's approval" },
      { state: "approved", step: "approved: checking rights, then publishing", approved_at: UPDATED },
      { state: "published", step: "published", published_at: UPDATED, ended_at: UPDATED },
      { state: "refused", step: "refused", refusal_reason: "the approver is no longer an admin", ended_at: UPDATED },
      { state: "expired", step: "expired", ended_at: UPDATED },
    ];
    const expected = reportResult(ORG, runOf({ ...saved, state: "waiting" }), REPORT, "PKR");
    for (const change of states) {
      const view = taskView({ orgId: ORG, run: runOf({ ...saved, ...change }), report: REPORT, currency: "PKR", instance: null });
      expect(view, change.state).toEqual({ ...COMMON, status: "completed", statusMessage: "report saved", result: expected });
    }
  });

  it("shows a failed run as completed, with its error as the tool error, which says what to do next", () => {
    const error = "A step of the report failed 4 times in a row. Start a new report.";
    const view = taskView({ orgId: ORG, run: runOf({ state: "failed", step: "failed", error, ended_at: UPDATED }), report: null, currency: "PKR", instance: null });
    expect(view).toEqual({
      ...COMMON,
      status: "completed",
      statusMessage: "report failed",
      result: { content: [{ type: "text", text: error }], isError: true },
    });
  });

  it("shows a cancelled run as cancelled, with the reason", () => {
    const reason = "the person who started it declined the report";
    const run = runOf({ state: "cancelled", step: "cancelled", cancelled_by: "person-1", cancel_reason: reason, ended_at: UPDATED });
    expect(taskView({ orgId: ORG, run, report: null, currency: "PKR", instance: null })).toEqual({
      ...COMMON,
      status: "cancelled",
      statusMessage: reason,
    });
  });

  it("never asks the instance about a run that has ended: a stopped instance changes nothing there", () => {
    const run = runOf({ state: "failed", step: "failed", error: "The report couldn't be started. Start a new report.", ended_at: UPDATED });
    expect(taskView({ orgId: ORG, run, report: null, currency: "PKR", instance: "gone" }).status).toBe("completed");
  });
});

describe("the task's result: the report (research R12)", () => {
  it("gives the period, the step 13 summary sentence and the approval note, and the report as structured content", () => {
    const result = reportResult(ORG, runOf({ state: "waiting" }), REPORT, "PKR");
    expect(result.content).toEqual([
      {
        type: "text",
        text:
          "Sales report for 2025-07 to 2026-06 (12 months): Totals: 3 orders, 7 units, revenue 12,450.00 PKR; best month " +
          'March 2026 (10,950.00); top products: "Green tea, 100 bags", "Rusk \\"Family\\" pack"; top customers: ' +
          '"Bismillah Traders", "Al-Noor Store". An admin\'s approval publishes it (approve_report).',
      },
    ]);
    expect(result.structuredContent).toEqual({
      run_id: RUN_ID,
      task_id: TASK_ID,
      period: { start: "2025-07", end: "2026-06", months: 12 },
      currency: "PKR",
      summary: summarize(REPORT),
    });
    expect(result.isError).toBeUndefined();
    // Every month of the period, in order across the year boundary.
    expect((result.structuredContent?.summary as { months: { month: string }[] }).months.map((line) => line.month)).toEqual([
      "2025-07", "2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
    ]);
  });

  it("names one month alone, and says when the period had no orders", () => {
    const period = { start: "2026-03", end: "2026-03" };
    const empty = mergePages(period, []);
    const result = reportResult(ORG, runOf({ state: "waiting", period_start: "2026-03", period_end: "2026-03" }), empty, "USD");
    expect(result.content[0]?.text).toBe(
      "Sales report for 2026-03 (1 month): Totals: 0 orders, 0 units, revenue 0.00 USD: no orders in that period. An admin's " +
        "approval publishes it (approve_report).",
    );
    expect(result.structuredContent).toMatchObject({ period: { start: "2026-03", end: "2026-03", months: 1 }, currency: "USD" });
  });

  it("says year for a calendar year, as step 13's reports do", () => {
    const period = { start: "2026-01", end: "2026-12" };
    const result = reportResult(ORG, runOf({ state: "waiting", period_start: "2026-01", period_end: "2026-12" }), mergePages(period, []), "PKR");
    expect(result.content[0]?.text).toBe(
      "Sales report for 2026-01 to 2026-12 (12 months): Totals: 0 orders, 0 units, revenue 0.00 PKR: no orders in that year. " +
        "An admin's approval publishes it (approve_report).",
    );
  });
});

describe("a task waiting for its starter's answer (User Story 3; research R7, R9)", () => {
  /** An 18-month run, counted, that asked its starter at 09:00 UTC on 11 December, with 24 hours to answer. */
  function asking(change: Partial<RunRecord> = {}): RunRecord {
    return runOf({
      period_start: "2025-01",
      period_end: "2026-06",
      state: "awaiting_confirmation",
      step: "waiting for the answer of the person who started it",
      orders_to_read: 12_345,
      pages_total: 25,
      pages_read: 0,
      asked_at: new Date("2026-12-11T09:00:00.000Z"),
      answer_by: new Date("2026-12-12T09:00:00.000Z"),
      ...change,
    });
  }

  /** The question's message in a view. */
  function messageOf(run: RunRecord): string | undefined {
    const view = taskView({ orgId: ORG, run, report: null, currency: "PKR", instance: "waiting" });
    return (view.inputRequests?.[CONFIRM_KEY] as { params?: { message?: string } } | undefined)?.params?.message;
  }

  it("gives input_required with the confirm-period form, which states the period, its months and its orders, and the deadline", () => {
    expect(taskView({ orgId: ORG, run: asking(), report: null, currency: "PKR", instance: "waiting" })).toEqual({
      ...COMMON,
      status: "input_required",
      statusMessage: "waiting for the answer of the person who started it, until 2026-12-12 09:00 UTC",
      inputRequests: {
        [CONFIRM_KEY]: {
          method: "elicitation/create",
          params: {
            mode: "form",
            message: "Build the sales report for 2025-01 to 2026-06? It covers 18 months and reads 12,345 orders.",
            requestedSchema: {
              type: "object",
              properties: {
                confirm: { type: "boolean", title: "Build this report", description: "Yes builds the report. No cancels the task." },
              },
              required: ["confirm"],
            },
          },
        },
      },
    });
  });

  it("counts one order in the singular, and a period without orders as 0 orders", () => {
    const thirteen = { period_start: "2025-01", period_end: "2026-01" };
    expect(messageOf(asking({ ...thirteen, orders_to_read: 1 }))).toBe(
      "Build the sales report for 2025-01 to 2026-01? It covers 13 months and reads 1 order.",
    );
    expect(messageOf(asking({ ...thirteen, orders_to_read: 0 }))).toBe(
      "Build the sales report for 2025-01 to 2026-01? It covers 13 months and reads 0 orders.",
    );
  });

  it("gives working, taking the answer, with no question, once an answer is recorded", () => {
    for (const answer of ["confirmed", "declined"] as const) {
      const run = asking({ answer, answered_at: new Date("2026-12-11T09:05:00.000Z") });
      expect(taskView({ orgId: ORG, run, report: null, currency: "PKR", instance: "waiting" }), answer).toEqual({
        ...COMMON,
        status: "working",
        statusMessage: "taking the answer",
      });
    }
  });

  it("gives failed, with -32603, when the job stopped while it waited", () => {
    for (const instance of ["errored", "terminated", "gone"] as const) {
      expect(taskView({ orgId: ORG, run: asking(), report: null, currency: "PKR", instance }), instance).toEqual({
        ...COMMON,
        status: "failed",
        statusMessage: JOB_STOPPED,
        error: { code: -32603, message: JOB_STOPPED },
      });
    }
  });
});
