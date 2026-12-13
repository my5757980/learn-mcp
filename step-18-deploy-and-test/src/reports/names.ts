// The sales-report Workflow's fixed names and limits (specs/step-13-cloudflare-workflows/
// contracts/sales-report-workflow.md; research R1, R2, R5, R7, R8; step 14: the question for a report
// over 12 months, specs/step-14-tasks/contracts/report-task-workflow.md). Tests use these names. Step 18:
// the Workflow's own name differs per environment (workflowName in src/shared/resource-names.ts).

export const WORKFLOW_BINDING = "SALES_REPORT";
export const WORKFLOW_CLASS = "SalesReportWorkflow";

/** The approval event's type: no dots, which the platform refuses (research R7). */
export const EVENT_TYPE = "report-approval";
/** How long a saved report waits for an admin's approval. */
export const APPROVAL_WINDOW = "7 days";
export const APPROVAL_DAYS = 7;

/** Step 14: the starter's answer's event type, sent by tasks/update once the answer is recorded (research R10). */
export const ANSWER_EVENT_TYPE = "report-confirmation";
/** How long the starter has to answer the question of a report over 12 months (research R9). */
export const ANSWER_WINDOW = "24 hours";
export const ANSWER_HOURS = 24;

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
  // Step 14: only for a period over 12 months, between counting the orders and reading them.
  ask: "ask for confirmation",
  answer: "wait for answer",
  take: "take answer",
  endWait: "end wait",
  page: (n: number) => `read orders page ${n}`,
  compute: "compute totals",
  save: "save report",
  wait: "wait for approval",
  publish: "publish report",
  expire: "record expiry",
  fail: "record failure",
} as const;
