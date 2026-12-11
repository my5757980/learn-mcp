import { describe, expect, it } from "vitest";
import {
  ASK_EVERY_MS,
  type CompletedReportView,
  NOTHING_TO_SHOW,
  type ReportStatusView,
  type ReportSummary,
  askingAbout,
  runIdOf,
  viewOf,
  viewOfResult,
} from "../../widgets/task-status/view.ts";

// The TaskStatus screen's logic (step 14, FR-025; specs/step-14-tasks/contracts/report-tools.md, "The
// TaskStatus screen"): pure functions, checked in Node. The screen draws from a tool result, and asks
// get_report_status again every 3 seconds while the run is on its way, until the report is saved or
// the run has ended.

const RUN_ID = "0b6f1c2e-6a8d-4c1e-9f3a-2d4b5c6e7f80";
const HANDLE = `fixture-a-${RUN_ID}`;

/** 7 products and 7 customers, so the screen shows only the top 5 of each. */
const SUMMARY: ReportSummary = {
  orders: 13,
  units: 56,
  revenue: "28000.00",
  months: [
    { month: "2025-01", orders: 0, units: 0, revenue: "0.00" },
    { month: "2025-02", orders: 13, units: 56, revenue: "28000.00" },
  ],
  top_products: Array.from({ length: 7 }, (_, i) => ({
    product_code: `P-${i + 1}`,
    name: `Product ${i + 1}`,
    units: i + 1,
    revenue: `${7 - i}000.00`,
  })),
  top_customers: Array.from({ length: 7 }, (_, i) => ({
    customer_id: i + 1,
    name: `Customer ${i + 1}`,
    orders: i + 1,
    revenue: `${7 - i}000.00`,
  })),
};

/** get_report_status's answer for a run on its way, which each test changes. */
const BUILDING: ReportStatusView = {
  run_id: RUN_ID,
  period: { start: "2025-01", end: "2025-02", months: 2 },
  state: "building",
  step: "reading orders, page 2 of 5",
  progress: { pages_read: 2, pages_total: 5 },
  answer_by: null,
  error: null,
  cancel_reason: null,
  currency: "PKR",
};

const TITLE = "Sales report for 2025-01 to 2025-02 (2 months)";
const FIVE = [1, 2, 3, 4, 5];

describe("the TaskStatus screen's view", () => {
  it("shows a saved report: the period, the totals, each month and the top 5 lists, in the company's currency", () => {
    const view = viewOf({ ...BUILDING, state: "waiting", step: "waiting for an admin's approval", progress: null, summary: SUMMARY });
    expect(view).toEqual({
      kind: "report",
      title: TITLE,
      note: "waiting for an admin's approval",
      totals: { orders: "13 orders", units: "56 units", revenue: "PKR 28,000.00" },
      months: [
        { key: "2025-01", label: "2025-01", detail: "0 orders, 0 units", revenue: "PKR 0.00" },
        { key: "2025-02", label: "2025-02", detail: "13 orders, 56 units", revenue: "PKR 28,000.00" },
      ],
      products: FIVE.map((n) => ({
        key: `P-${n}`,
        label: `Product ${n}`,
        detail: n === 1 ? "1 unit" : `${n} units`,
        revenue: `PKR ${8 - n},000.00`,
      })),
      customers: FIVE.map((n) => ({
        key: String(n),
        label: `Customer ${n}`,
        detail: n === 1 ? "1 order" : `${n} orders`,
        revenue: `PKR ${8 - n},000.00`,
      })),
    });
    expect(askingAbout(view)).toBeNull();
  });

  it("shows a completed task's report the same way, with no state to note", () => {
    const completed: CompletedReportView = {
      run_id: RUN_ID,
      period: { start: "2025-03", end: "2025-03", months: 1 },
      currency: "USD",
      summary: SUMMARY,
    };
    const view = viewOf(completed);
    expect(view).toMatchObject({
      kind: "report",
      title: "Sales report for 2025-03 (1 month)",
      note: null,
      totals: { orders: "13 orders", units: "56 units", revenue: "USD 28,000.00" },
    });
    expect(askingAbout(view)).toBeNull();
  });

  it("shows a run building with its state, its step and a bar of the pages read, and keeps asking", () => {
    const view = viewOf(BUILDING);
    expect(view).toEqual({
      kind: "progress",
      runId: RUN_ID,
      title: TITLE,
      state: "Building the report",
      step: "reading orders, page 2 of 5",
      bar: { read: 2, total: 5, share: 0.4, label: "2 of 5 pages read" },
      answerBy: null,
    });
    expect(askingAbout(view)).toBe(RUN_ID);
    expect(ASK_EVERY_MS).toBe(3_000);
  });

  it("never draws the bar past full, and draws none before the pages are counted", () => {
    // The job reads on when orders arrive after it counted them: its step then says "page 7 of 7".
    expect(viewOf({ ...BUILDING, progress: { pages_read: 7, pages_total: 5 } })).toMatchObject({
      bar: { read: 7, total: 7, share: 1, label: "7 of 7 pages read" },
    });
    expect(viewOf({ ...BUILDING, progress: { pages_read: 0, pages_total: 1 } })).toMatchObject({
      bar: { read: 0, total: 1, share: 0, label: "0 of 1 page read" },
    });
    expect(viewOf({ ...BUILDING, step: "starting", progress: { pages_read: 0, pages_total: null } })).toMatchObject({
      kind: "progress",
      step: "starting",
      bar: null,
    });
  });

  it("shows a run waiting for its starter's answer with the deadline, and keeps asking", () => {
    const view = viewOf({
      ...BUILDING,
      state: "awaiting_confirmation",
      step: "waiting for the answer of the person who started it",
      progress: null,
      answer_by: "2026-12-12T09:00:00.000Z",
    });
    expect(view).toEqual({
      kind: "progress",
      runId: RUN_ID,
      title: TITLE,
      state: "Waiting for an answer",
      step: "waiting for the answer of the person who started it",
      bar: null,
      answerBy: "2026-12-12 09:00 UTC",
    });
    expect(askingAbout(view)).toBe(RUN_ID);
  });

  it("gives a cancelled run's reason and a failed run's error, and stops asking", () => {
    const cancelled = viewOf({ ...BUILDING, state: "cancelled", step: "cancelled", progress: null, cancel_reason: "cancelled by an admin" });
    expect(cancelled).toEqual({ kind: "ended", title: TITLE, message: "The report was cancelled: cancelled by an admin." });
    expect(askingAbout(cancelled)).toBeNull();

    // A job that stopped after the report was saved still shows its error, not the report.
    const error = "The report's job stopped: The sales database isn't reachable right now. Start a new report.";
    const failed = viewOf({ ...BUILDING, state: "failed", step: "failed", progress: null, error, summary: SUMMARY });
    expect(failed).toEqual({ kind: "ended", title: TITLE, message: `The report failed. ${error}` });
    expect(askingAbout(failed)).toBeNull();
  });

  it("takes the run from a task handle's last 36 characters, and none from a malformed handle", () => {
    expect(runIdOf(HANDLE)).toBe(RUN_ID);
    expect(runIdOf(`org-with-dashes-${RUN_ID}`)).toBe(RUN_ID);
    const malformed: unknown[] = [
      "",
      "nope",
      RUN_ID,
      `-${RUN_ID}`,
      `fixture-a_${RUN_ID}`,
      `fixture-a-${RUN_ID.toUpperCase()}`,
      `fixture-a-${RUN_ID.slice(1)}`,
      `fixture-a-${RUN_ID}x`,
      42,
      null,
      undefined,
    ];
    for (const handle of malformed) expect(runIdOf(handle), String(handle)).toBeNull();
  });

  it("follows a task that has just started by its handle, and asks about its run", () => {
    const view = viewOfResult({ text: "", taskId: HANDLE });
    expect(view).toEqual({ kind: "started", runId: RUN_ID });
    expect(askingAbout(view)).toBe(RUN_ID);
    expect(viewOfResult({ text: "", taskId: "nope" })).toEqual({ kind: "ended", title: null, message: NOTHING_TO_SHOW });
  });

  it("reads a tool result: a refusal in the tool's own words, or its structured content", () => {
    expect(viewOfResult({ isError: true, text: "No report run with that ID in this company." })).toEqual({
      kind: "ended",
      title: null,
      message: "No report run with that ID in this company.",
    });
    expect(viewOfResult({ isError: true, text: "" })).toEqual({ kind: "ended", title: null, message: NOTHING_TO_SHOW });
    expect(viewOfResult({ text: "Report is being built.", structuredContent: BUILDING })).toEqual(viewOf(BUILDING));
  });
});
