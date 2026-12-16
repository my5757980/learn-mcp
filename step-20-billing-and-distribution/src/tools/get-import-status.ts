import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { MAX_ROWS } from "../imports/csv";
import type { ReasonCode } from "../imports/rows";
import { IMPORT_STATES, type ImportStatus, LISTED_FAILURES, readStatus } from "../imports/store";
import { withTenant } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { errorResult, failedCallResult } from "./results";

// Step 12: how one of the caller's imports is going (User Story 3; contracts/mcp-tools.md; research
// R13). It reads the import, its counts and its first failed rows in one read-only transaction. Only
// the caller's own imports in this company are found: the company comes from the verified token and
// the starter must be the caller, so any other import gets the same "not found" answer. Every member
// may use it, so an admin who was demoted can still follow the imports they started. It changes
// nothing, so the step 11 change limit doesn't count it.

const NAME = "get_import_status";
const TITLE = "Import status";

/** One answer for another person's import, another company's and an ID that doesn't exist (FR-020). */
export const IMPORT_NOT_FOUND = "No import with that ID was found among your imports in this company.";
export const NO_IMPORTS = "You haven't started any imports in this company.";

/** A short name for each reason, for the counts after the listed rows ("12 bad quantity"). */
const REASON_LABELS: Record<ReasonCode, string> = {
  values: "wrong number of values",
  quote: "unclosed quote",
  long: "value too long",
  order_date: "bad date",
  future_date: "date after today",
  customer_id: "bad customer number",
  product_code: "bad product code",
  quantity: "bad quantity",
  unknown_customer: "unknown customer",
  unknown_product: "unknown product",
  stopped: "stopped",
  gave_up: "given up after retries",
};

export const GetImportStatusInput = z.strictObject({
  import_id: z
    .uuid({ error: "import_id must be an import ID that bulk_import_orders gave, such as 0b6c1f9e-4d2a-4c8e-9f1a-2b3c4d5e6f70" })
    .optional()
    .describe("The import ID from bulk_import_orders. Leave it out for your latest import."),
});

const Count = z.int().min(0).max(MAX_ROWS);

export const GetImportStatusOutput = z.object({
  import_id: z.uuid().describe("The import's ID."),
  status: z
    .enum(IMPORT_STATES)
    .describe(
      "queued: no row recorded yet; running: some rows recorded; finished: every row recorded; stopped: refused part " +
        "way because its starter lost the right to import, or the company moved to a smaller plan; failed: it couldn't be queued.",
    ),
  started_at: z.iso.datetime().describe("When it was started, ISO 8601 in UTC."),
  finished_at: z.iso.datetime().nullable().describe("When its last row was recorded, or when it failed. Null until then."),
  rows_total: z.int().min(1).max(MAX_ROWS).describe("The rows queued."),
  rows_done: Count.describe("The rows imported as orders."),
  rows_failed: Count.describe("The rows that couldn't be imported."),
  rows_waiting: Count.describe("The rows not recorded yet: rows_total - rows_done - rows_failed."),
  stop_reason: z.string().nullable().describe("Why it stopped or failed. Null otherwise."),
  failures: z
    .array(
      z.object({
        row: z.int().min(2).describe("The row's line number in the CSV text."),
        reason: z.string().describe("What was wrong with it, and what is allowed."),
      }),
    )
    .max(LISTED_FAILURES)
    .describe("The first 10 failed rows, by row number."),
  failures_by_reason: z
    .array(
      z.object({
        code: z.string().describe("The reason's code, such as unknown_product or quantity."),
        count: z.int().min(1).describe("How many failed rows have it."),
      }),
    )
    .describe("Every failed row, counted by reason, the most common first."),
});

/** Registers `get_import_status`, for every member of the caller's company. */
export function registerGetImportStatus(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Shows how one of your imports is going: whether it has finished, how many rows were imported and which rows " +
        "failed and why. Give the import ID that bulk_import_orders returned, or leave it out for your latest import. " +
        "Shows only imports you started, in this company.",
      inputSchema: GetImportStatusInput,
      outputSchema: GetImportStatusOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ import_id }) => {
      try {
        const status = await withTenant(ctx, env, "read", (db) => readStatus(db, ctx.userId, import_id));
        if (status === undefined) return errorResult(import_id === undefined ? NO_IMPORTS : IMPORT_NOT_FOUND);
        const { failures, ...rest } = status;
        return {
          content: [{ type: "text", text: statusText(status) }],
          structuredContent: { ...rest, failures: failures.map(({ row, reason }) => ({ row, reason })) },
        };
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** The status in a few sentences: the state and counts, the first failed rows, then the rest by reason. */
export function statusText(status: ImportStatus): string {
  const { rows_total: total, rows_done: done, rows_failed: failed } = status;
  const started = `${status.started_at.slice(0, 10)} ${status.started_at.slice(11, 16)} UTC`;
  const ofTotal = `of ${count(total)} ${total === 1 ? "row" : "rows"}`;
  const notDone = total - done;
  const state: Record<ImportStatus["status"], string> = {
    queued: `is queued: 0 ${ofTotal} recorded so far.`,
    running: `is running: ${count(done + failed)} ${ofTotal} recorded so far (${count(done)} imported, ${count(failed)} failed).`,
    finished: `has finished: ${count(done)} ${ofTotal} imported, ${count(failed)} failed.`,
    stopped:
      `was stopped: ${sentence(status.stop_reason ?? "")} ${wereImported(done)} before it stopped; ` +
      `${count(notDone)} ${notDone === 1 ? "wasn't" : "weren't"}.`,
    failed: `couldn't be queued, so it failed. ${wereImported(done)}.`,
  };
  const parts = [`Import \`${status.import_id}\`, started ${started}, ${state[status.status]}`];
  for (const failure of status.failures) parts.push(`Row ${failure.row}: ${sentence(failure.reason)}`);
  const more = failed - status.failures.length;
  if (more > 0) parts.push(`And ${count(more)} more: ${unlistedByReason(status)}.`);
  if (status.status === "queued" || status.status === "running") parts.push("Ask again in a minute.");
  return parts.join(" ");
}

/** The failed rows not listed, counted by reason: every failure's count less the listed rows'. */
function unlistedByReason(status: ImportStatus): string {
  const left = new Map(status.failures_by_reason.map(({ code, count }) => [code, count]));
  for (const failure of status.failures) left.set(failure.code, (left.get(failure.code) ?? 0) - 1);
  return [...left]
    .filter(([, n]) => n > 0)
    .sort(([codeA, a], [codeB, b]) => b - a || (codeA < codeB ? -1 : 1))
    .map(([code, n]) => `${count(n)} ${REASON_LABELS[code]}`)
    .join(", ");
}

const count = (n: number) => n.toLocaleString("en-US");
const wereImported = (n: number) => `${count(n)} ${n === 1 ? "row was" : "rows were"} imported`;
/** The text as a sentence: a full stop added unless it already ends one. */
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
