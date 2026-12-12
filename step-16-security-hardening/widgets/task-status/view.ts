import { counted, money } from "../shared/format";

// The TaskStatus screen's logic (step 14, FR-025; specs/step-14-tasks/contracts/report-tools.md, "The
// TaskStatus screen"). Pure functions, so test/widgets/task-status.test.ts checks them in Node. The
// screen draws from a tool result: generate_sales_report's task handle or completed result, or
// get_report_status's run. While the run is on its way, it asks get_report_status about it again
// every 3 seconds, and it stops once the report is saved or the run has ended.

/** How often the screen asks get_report_status while the run is on its way. */
export const ASK_EVERY_MS = 3_000;

/** What the screen says when a result holds nothing it can show. */
export const NOTHING_TO_SHOW = "This screen got no report to show. Ask about the report in the chat.";

/** A run's states, as get_report_status gives them. */
export type RunState =
  | "building"
  | "awaiting_confirmation"
  | "waiting"
  | "approved"
  | "published"
  | "refused"
  | "expired"
  | "failed"
  | "cancelled";

/** A report's summary, as get_report_status and a completed task give it. Amounts are text with two decimals. */
export interface ReportSummary {
  orders: number;
  units: number;
  revenue: string;
  months: { month: string; orders: number; units: number; revenue: string }[];
  top_products: { product_code: string; name: string; units: number; revenue: string }[];
  top_customers: { customer_id: number; name: string; orders: number; revenue: string }[];
}

/** The period a report covers: its first and last months, as YYYY-MM, and how many months. */
export interface ReportPeriod {
  start: string;
  end: string;
  months: number;
}

/** get_report_status's structured result: the part the screen reads (test/helpers/screen-types.ts checks it). */
export interface ReportStatusView {
  run_id: string;
  period: ReportPeriod;
  state: RunState;
  step: string;
  progress: { pages_read: number; pages_total: number | null } | null;
  answer_by: string | null;
  error: string | null;
  cancel_reason: string | null;
  currency: string;
  summary?: ReportSummary;
}

/** A completed task's structured result (src/tasks/view.ts): the saved report, with no state. */
export interface CompletedReportView {
  run_id: string;
  period: ReportPeriod;
  currency: string;
  summary: ReportSummary;
}

/** The parts of a tool result the screen reads. */
export interface ScreenResult {
  isError?: boolean;
  /** The result's text, which every tool returns beside its structured content. */
  text: string;
  structuredContent?: unknown;
  /** A task that has just started gives its handle here (contracts/tasks-extension.md). */
  taskId?: unknown;
}

/** One line of a list, ready to draw. */
export interface Line {
  key: string;
  label: string;
  detail: string;
  revenue: string;
}

/** The bar of pages read. share runs from 0 to 1. */
export interface Bar {
  read: number;
  total: number;
  share: number;
  label: string;
}

/** What the screen shows. */
export type TaskView =
  /** The report, once it is saved: nothing more to ask. note is the run's step, when the result has one. */
  | {
      kind: "report";
      title: string;
      note: string | null;
      totals: { orders: string; units: string; revenue: string };
      months: Line[];
      products: Line[];
      customers: Line[];
    }
  /** The run on its way: what it is doing, its bar or the end of its answer window, and the run to ask about. */
  | { kind: "progress"; runId: string; title: string; state: string; step: string; bar: Bar | null; answerBy: string | null }
  /** A task that has just started: only its run is known, so the screen asks about it. */
  | { kind: "started"; runId: string }
  /** The run ended without a report, or the tool refused: why. */
  | { kind: "ended"; title: string | null; message: string };

/** The most lines of each top list the screen shows: the summary's top 5. */
const TOP = 5;

/** A run ID as the server makes it (crypto.randomUUID): lowercase, so a handle ends with exactly one. */
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The run a task handle names: its last 36 characters, after the company and a dash. Null for
 * anything else. Which company the run belongs to is never decided here: get_report_status reads it
 * in the caller's own company only.
 */
export function runIdOf(handle: unknown): string | null {
  if (typeof handle !== "string" || handle.length < 38) return null;
  const runId = handle.slice(-36);
  return handle[handle.length - 37] === "-" && RUN_ID.test(runId) ? runId : null;
}

/** The screen's view of a tool result: a refusal in the tool's words, its structured content, or a task's handle. */
export function viewOfResult(result: ScreenResult): TaskView {
  if (result.isError === true) return { kind: "ended", title: null, message: result.text || NOTHING_TO_SHOW };
  if (result.structuredContent !== undefined && result.structuredContent !== null) {
    // The tool's checked output (its outputSchema, or the completed task's result), as call-tool.ts reads it.
    return viewOf(result.structuredContent as ReportStatusView | CompletedReportView);
  }
  const runId = runIdOf(result.taskId);
  return runId === null ? { kind: "ended", title: null, message: NOTHING_TO_SHOW } : { kind: "started", runId };
}

/**
 * The screen's view of a run or a completed task. A run that failed or was cancelled shows why, even
 * when its report was saved before the job stopped; a saved report shows the report; a run building
 * or waiting for its starter's answer shows its progress.
 */
export function viewOf(view: ReportStatusView | CompletedReportView): TaskView {
  const title = titleOf(view.period);
  if (!("state" in view)) return reportView(title, null, view.summary, view.currency);
  if (view.state === "failed") return { kind: "ended", title, message: `The report failed. ${view.error ?? "Start a new report."}` };
  if (view.state === "cancelled") {
    return { kind: "ended", title, message: `The report was cancelled: ${view.cancel_reason ?? "no reason was given"}.` };
  }
  if (view.summary !== undefined) return reportView(title, view.step, view.summary, view.currency);
  if (view.state === "building") {
    return { kind: "progress", runId: view.run_id, title, state: "Building the report", step: view.step, bar: barOf(view.progress), answerBy: null };
  }
  if (view.state === "awaiting_confirmation") {
    const answerBy = view.answer_by === null ? null : utcMinute(view.answer_by);
    return { kind: "progress", runId: view.run_id, title, state: "Waiting for an answer", step: view.step, bar: null, answerBy };
  }
  // A saved state always comes with its summary; without one, the step says where the run stands.
  return { kind: "ended", title, message: view.step };
}

/** The run to ask get_report_status about, while the run is on its way; null once there is nothing more to ask. */
export function askingAbout(view: TaskView): string | null {
  return view.kind === "progress" || view.kind === "started" ? view.runId : null;
}

/** "Sales report for 2025-07 to 2026-06 (12 months)", or "for 2026-03 (1 month)", as the task's own text says it. */
function titleOf(period: ReportPeriod): string {
  const months = period.start === period.end ? period.start : `${period.start} to ${period.end}`;
  return `Sales report for ${months} (${counted(period.months, "month", "months")})`;
}

/** The pages read, of the pages the job expects; the job reads on past its count when orders arrive, so never past full. */
function barOf(progress: ReportStatusView["progress"]): Bar | null {
  if (progress === null || progress.pages_total === null) return null;
  const read = progress.pages_read;
  const total = Math.max(read, progress.pages_total);
  return { read, total, share: total === 0 ? 0 : read / total, label: `${read} of ${counted(total, "page", "pages")} read` };
}

/** A time as the server's texts give it: "2026-12-12 09:00 UTC". */
function utcMinute(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

function reportView(title: string, note: string | null, summary: ReportSummary, currency: string): TaskView {
  const amount = (revenue: string) => money(revenue, currency);
  return {
    kind: "report",
    title,
    note,
    totals: {
      orders: counted(summary.orders, "order", "orders"),
      units: counted(summary.units, "unit", "units"),
      revenue: amount(summary.revenue),
    },
    months: summary.months.map((month) => ({
      key: month.month,
      label: month.month,
      detail: `${counted(month.orders, "order", "orders")}, ${counted(month.units, "unit", "units")}`,
      revenue: amount(month.revenue),
    })),
    products: summary.top_products.slice(0, TOP).map((product) => ({
      key: product.product_code,
      label: product.name,
      detail: counted(product.units, "unit", "units"),
      revenue: amount(product.revenue),
    })),
    customers: summary.top_customers.slice(0, TOP).map((customer) => ({
      key: String(customer.customer_id),
      label: customer.name,
      detail: counted(customer.orders, "order", "orders"),
      revenue: amount(customer.revenue),
    })),
  };
}
