// Step 20: what each tool call costs, in credits (BILLING.md; specs/step-20-billing-and-distribution/
// plan.md, decision 1). A company's plan gives it a number of credits a month.
//
// Credits, not calls: a year's report reads thousands of orders, and reading one product reads one row.
// A cost comes only from the tool's name and its checked arguments, so the same call always costs the
// same, and the model or the person can be told the price before anything runs. Nothing here reads a
// database or the clock, except to fill in the months a report's arguments leave out.
//
// Free tools let a company at its limit still see its plan and upgrade, follow and approve work it has
// already paid for, and manage its members. Taking someone's access away must never wait for a payment.

import { choosePeriod, monthCount } from "../reports/period";

/** A fixed cost, or one worked out from the call's checked arguments. */
type Cost = number | ((input: Record<string, unknown>) => number);

/** A plain read or a change. */
const READ_OR_CHANGE = 1;

/** A search by meaning (it embeds the question on Workers AI), a business question, or the dashboard. */
const SEARCH_OR_ANALYSIS = 2;

/** Each month a report covers. A year is 24 credits. */
export const CREDITS_PER_REPORT_MONTH = 2;

/** The lines of CSV that one credit imports: one queued batch (src/imports/message.ts). */
export const IMPORT_LINES_PER_CREDIT = 50;

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** 2 credits for each month of the period. A period the tool will refuse costs nothing. */
function periodReport(input: Record<string, unknown>): number {
  const chosen = choosePeriod(text(input.start_month), text(input.end_month));
  return chosen.ok ? monthCount(chosen.period) * CREDITS_PER_REPORT_MONTH : 0;
}

/**
 * 1 credit for every 50 lines after the header, rounded up. It only counts the lines, and leaves
 * reading them to the tool: a quoted value with a line break in it makes the file a little longer, never
 * cheaper.
 */
function importLines(input: Record<string, unknown>): number {
  const lines = (text(input.csv) ?? "").split("\n").filter((line) => line.trim() !== "").length;
  return Math.max(1, Math.ceil((lines - 1) / IMPORT_LINES_PER_CREDIT));
}

/**
 * Every tool's cost. test/billing/credits.test.ts fails when a registered tool has no line here, and
 * creditsFor refuses such a tool at run time, so a new tool is never free by accident.
 */
export const TOOL_CREDITS: Readonly<Record<string, Cost>> = {
  // Free: the plan, work already paid for, and the company's members.
  get_my_plan: 0,
  upgrade_plan: 0,
  get_import_status: 0,
  get_report_status: 0,
  approve_report: 0,
  list_my_companies: 0,
  list_company_members: 0,
  invite_member: 0,
  remove_member: 0,
  // 1 credit: a plain read or a change.
  add_policy_document: READ_OR_CHANGE,
  add_to_draft: READ_OR_CHANGE,
  clear_draft: READ_OR_CHANGE,
  compare_designs: READ_OR_CHANGE,
  create_order: READ_OR_CHANGE,
  describe_schema: READ_OR_CHANGE,
  get_company_settings: READ_OR_CHANGE,
  get_sales_summary: READ_OR_CHANGE,
  list_orders: READ_OR_CHANGE,
  list_recent_events: READ_OR_CHANGE,
  open_order_form: READ_OR_CHANGE,
  submit_draft: READ_OR_CHANGE,
  update_company_playbook: READ_OR_CHANGE,
  update_company_settings: READ_OR_CHANGE,
  view_draft: READ_OR_CHANGE,
  // 2 credits: a search by meaning, a business question, the dashboard.
  answer_business_question: SEARCH_OR_ANALYSIS,
  find_products: SEARCH_OR_ANALYSIS,
  search_sales_policy: SEARCH_OR_ANALYSIS,
  show_sales_dashboard: SEARCH_OR_ANALYSIS,
  // By size.
  start_sales_report: 12 * CREDITS_PER_REPORT_MONTH,
  generate_sales_report: periodReport,
  bulk_import_orders: importLines,
};

/** What one call costs, or undefined for a tool nobody has priced yet: it must not run. */
export function creditsFor(tool: string, input: unknown): number | undefined {
  if (!Object.hasOwn(TOOL_CREDITS, tool)) return undefined;
  const cost = TOOL_CREDITS[tool];
  if (typeof cost === "number") return cost;
  return cost(typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {});
}

/** "1 credit", "24 credits", "25,000 credits". */
export function creditsText(credits: number): string {
  return `${credits.toLocaleString("en-US")} ${credits === 1 ? "credit" : "credits"}`;
}
