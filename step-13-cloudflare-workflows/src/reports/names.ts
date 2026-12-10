// The sales-report Workflow's fixed names and limits (specs/step-13-cloudflare-workflows/
// contracts/sales-report-workflow.md; research R1, R2, R5, R7, R8). Tests use these names.

export const WORKFLOW_NAME = "learn-mcp-step-13-sales-report";
export const WORKFLOW_BINDING = "SALES_REPORT";
export const WORKFLOW_CLASS = "SalesReportWorkflow";

/** The approval event's type: no dots, which the platform refuses (research R7). */
export const EVENT_TYPE = "report-approval";
/** How long a saved report waits for an admin's approval. */
export const APPROVAL_WINDOW = "7 days";
export const APPROVAL_DAYS = 7;

/** Orders read per page step, and the most page steps a run may take (100,000 orders). */
export const PAGE_SIZE = 500;
export const MAX_PAGES = 200;

/** Every step: four tries, 10, 20 and 40 seconds apart, each at most 2 minutes (research R8). */
export const STEP_CONFIG = {
  retries: { limit: 3, delay: "10 seconds", backoff: "exponential" },
  timeout: "2 minutes",
} as const;

/** The steps' names, in order. */
export const STEP = {
  start: "start run",
  page: (n: number) => `read orders page ${n}`,
  compute: "compute totals",
  save: "save report",
  wait: "wait for approval",
  publish: "publish report",
  expire: "record expiry",
  fail: "record failure",
} as const;
