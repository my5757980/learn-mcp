// The MCP Tasks extension's fixed names, numbers and messages (specs/step-14-tasks/contracts/
// tasks-extension.md; research R1, R5, R6, R9, R10). Tests use these names.

/** The extension's ID, as a client declares it and as server/discover lists it. */
export const TASKS_EXTENSION = "io.modelcontextprotocol/tasks";

/** The tool that answers with a task. */
export const GENERATE_TOOL = "generate_sales_report";

/** The key of the one question a task asks: the confirmation of a report of more than 12 months. */
export const CONFIRM_KEY = "confirm-period";

/** How often a client should read a task, in milliseconds (research R7). */
export const POLL_INTERVAL_MS = 5000;

/** The tool's answer to a client that didn't declare Tasks: what to use instead (FR-008). */
export const NEEDS_TASKS =
  "generate_sales_report runs as an MCP task, and this client didn't say it supports Tasks. Use start_sales_report, then get_report_status.";

/** The tool's answer when a report of more than 12 months needs a form the client can't show (FR-013). */
export const NEEDS_FORMS = "This client can't show the confirmation a report over 12 months needs. Choose 12 months or fewer.";

/** The -32021 message of tasks/get, tasks/update and tasks/cancel from a request that didn't declare Tasks. */
export const TASKS_REQUIRED = "Missing required client capability: io.modelcontextprotocol/tasks";

/** The same answer for another company's, a malformed and an unknown handle (FR-019, research R5). */
export const TASK_NOT_FOUND = "Task not found.";

/** tasks/update from anyone but the starter (FR-014, research R6). */
export const NOT_THE_STARTER = "Only the person who started this report can answer its question.";

/** tasks/cancel from a member who didn't start it (FR-017, research R6). */
export const CANNOT_CANCEL = "Only the person who started this report, or an admin of the company, can cancel it.";

/** A confirm-period answer of the wrong shape (research R9). */
export const BAD_ANSWER = "The answer must accept with confirm true or false, or decline.";

/** The answer was recorded, but its event couldn't reach the job, so the record was undone (research R10). */
export const ANSWER_NOT_SENT = "The answer couldn't reach the report's job. Send it again.";

/** A job that stopped without recording why: the task is failed (research R7). */
export const JOB_STOPPED = "The report's job stopped before it finished. Start a new report.";
