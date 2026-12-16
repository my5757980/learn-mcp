import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { chargeText } from "../billing/cost-confirmation";
import { planOfCall } from "../billing/gate";
import type { PlanId } from "../billing/store";
import { MAX_ROWS, parseOrdersCsv } from "../imports/csv";
import { type ImportBatch, MAX_BATCHES, MAX_SEND_BYTES, buildBatches, fitsOneSend, measureBatches } from "../imports/message";
import { markImportFailed, saveImport } from "../imports/store";
import { OrderOutcomeUnknownError } from "../sales/db";
import { inSpan } from "../observability/spans";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { type TenantContext, envelopeFor } from "../tenant";
import { type ToolResult, errorResult, failedCallResult, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";
import { type Confirmation, confirm, confirmationInput } from "../security/confirm";
import type { InputRequiredResult } from "@modelcontextprotocol/server";

// Step 12: imports past orders from CSV text in the background (User Story 1; contracts/mcp-tools.md;
// research R5 and R6). The tool only checks the file, saves the import and queues its rows, 50 to a
// message, so it answers at once. This Worker's own queue consumer (src/imports/consumer.ts) writes
// the orders, re-checking the starter's rights before every batch. The company and the starter come
// from the verified token and travel in each message's envelope; no argument names either.

const NAME = "bulk_import_orders";
const TITLE = "Import orders from CSV";

export const BulkImportOrdersInput = z.strictObject({
  csv: z
    .string({ error: "csv must be the CSV text: a header line, then one row per order" })
    .min(1, { error: "csv must be the CSV text: a header line, then one row per order" })
    .max(100_000, { error: "csv is over 100,000 characters. Split the file and import each part." })
    .describe("The CSV text, header first: order_date,customer_id,product_code,quantity. At most 1,000 rows."),
  // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
  confirmation: confirmationInput,
});

export const BulkImportOrdersOutput = z.object({
  import_id: z.uuid().describe("The import's ID, for get_import_status."),
  status: z.literal("queued").describe("Always queued: the rows are written in the background."),
  rows_queued: z.int().min(1).max(MAX_ROWS).describe("The rows queued, the ones that will fail included."),
  batches: z.int().min(1).max(MAX_BATCHES).describe("The batches of up to 50 rows they were queued in."),
});

/** Sends an import's messages in one send: the queue binding's sendBatch, or a test's stand-in. */
export type SendBatches = (messages: MessageSendRequest<ImportBatch>[]) => Promise<unknown>;

/**
 * What the tool's MCP call brings with it: how to ask the person to confirm (step 16), and the plan the
 * call was counted on, which the import keeps (step 20). The tool always passes it; a test of the work
 * may leave it out.
 */
export interface ImportCall {
  planId: PlanId;
  approve: (summary: string) => Promise<Confirmation>;
}

/** Registers `bulk_import_orders`, listed to everyone and refused to anyone but an admin. */
export function registerBulkImportOrders(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Imports past orders from CSV text in the background, for this company. Only an admin can. The first line must " +
        "name the columns order_date, customer_id, product_code and quantity, in any order. Each row is one order of one " +
        "product: an order with several products is several rows. Dates are YYYY-MM-DD, not after today (UTC). At most " +
        "1,000 rows. The answer comes at once with an import ID; the rows are written over the next minute or so. Rows " +
        "that can't be imported are reported by get_import_status with their row number and reason. Importing the same " +
        "file again imports its rows again.",
      inputSchema: BulkImportOrdersInput,
      outputSchema: BulkImportOrdersOutput,
      // Each call imports again, so not idempotent; it only adds orders, so not destructive; only the
      // company's own data, so not open world.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ csv, confirmation }, extra) =>
      startImport(
        ctx,
        env,
        csv,
        // Step 17: a queue.send span (src/observability/spans.ts), with the queue and how many batches.
        (messages) =>
          inSpan("queue.send", { queue: "order-imports", messages: messages.length, "request.id": ctx.requestId }, () =>
            env.ORDER_IMPORTS.sendBatch(messages),
          ),
        {
          planId: planOfCall(extra),
          // Step 16: imported orders can't be removed, so the person confirms the import first. Step 20:
          // the same question says what it costs, so a large import never needs a second one.
          approve: (summary) =>
            confirm(extra, ctx, {
              tool: NAME,
              args: { csv },
              confirmation,
              word: "IMPORT",
              summary: [summary, chargeText(extra)].filter(Boolean).join(" "),
            }),
        },
      ),
  );
}

/**
 * The tool's work, in research R6's order: the change limit, the role, the file, the size of its
 * batches, then the import saved as `queued` and its batches sent in one send. Nothing is saved or
 * queued for a refused file. `send` is a parameter so a test can make the send fail.
 */
// Without `call` (a test of the work) the answer is always a tool result.
export function startImport(ctx: TenantContext, routerEnv: RouterEnv, csv: string, send: SendBatches): Promise<ToolResult>;
export function startImport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  csv: string,
  send: SendBatches,
  call: ImportCall,
): Promise<ToolResult | InputRequiredResult>;
export async function startImport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  csv: string,
  send: SendBatches,
  call?: ImportCall,
): Promise<ToolResult | InputRequiredResult> {
  // Step 11: the change limit first (src/tools/write-limit.ts).
  const refused = await refuseOverLimit(ctx, NAME);
  if (refused) return refused;
  if (ctx.role !== "admin") return errorResult(needsAdmin("import orders", ctx.role));

  const parsed = parseOrdersCsv(csv);
  if (!parsed.ok) return errorResult(parsed.refusal);

  // A new random ID: it needs no lock, can't be guessed, and is in every message before anything is
  // saved, so the size below is exactly what will be sent.
  const importId = crypto.randomUUID();
  const batches = buildBatches(envelopeFor(ctx), importId, parsed.rows);
  const measured = measureBatches(batches);
  if (!fitsOneSend(measured)) {
    return errorResult(
      `The CSV is too large to queue in one go (${Math.ceil(measured.total / 1000)} KB of batches; the most is ` +
        `${MAX_SEND_BYTES / 1000} KB), because some values are very long. Split the file and import each part.`,
    );
  }

  if (call !== undefined) {
    const rows = parsed.rows.length === 1 ? "1 row" : `${parsed.rows.length} rows`;
    const confirmed = await call.approve(
      `This imports ${rows} of past orders into this company, as new orders that everyone in it sees. Imported orders can't be removed afterwards.`,
    );
    if (!confirmed.confirmed) return confirmed.result;
  }

  // Saved before its batches leave, so every batch finds its import.
  const newImport = {
    importId,
    createdBy: ctx.userId,
    requestId: ctx.requestId,
    rowsTotal: parsed.rows.length,
    batchesTotal: batches.length,
    planId: call?.planId ?? "free",
  };
  try {
    await withTenant(ctx, routerEnv, "write", (db) => saveImport(db, newImport));
  } catch (error) {
    if (error instanceof OrderOutcomeUnknownError) {
      // The save may have committed before the answer was lost. Nothing was queued either way, so
      // the import is marked failed if it exists, and trying again can't import anything twice.
      await withTenant(ctx, routerEnv, "write", (db) => markImportFailed(db, importId)).catch(() => {});
      return errorResult(`The sales database isn't reachable right now. Try again in a moment. (ref ${error.reference})`);
    }
    return failedCallResult(NAME, ctx, error);
  }

  try {
    await send(batches.map((body) => ({ body, contentType: "json" as const })));
  } catch (error) {
    return sendFailedResult(ctx, routerEnv, importId, error);
  }

  const rows = parsed.rows.length;
  const rowsText = `${rows.toLocaleString("en-US")} row${rows === 1 ? "" : "s"}`;
  const batchesText = `${batches.length} batch${batches.length === 1 ? "" : "es"}`;
  return {
    content: [
      {
        type: "text",
        text:
          `Import \`${importId}\` started: ${rowsText} queued in ${batchesText}. The orders are written in the background, ` +
          "usually within a minute. Ask for its progress with get_import_status.",
      },
    ],
    structuredContent: { import_id: importId, status: "queued", rows_queued: rows, batches: batches.length },
  };
}

/**
 * The send failed. The docs don't say whether a failed sendBatch queued none of its messages, so the
 * import is marked failed, which stops any batch that arrives anyway, and the answer asks the person
 * to check the status before trying again (FR-009).
 */
async function sendFailedResult(ctx: TenantContext, routerEnv: RouterEnv, importId: string, error: unknown): Promise<ToolResult> {
  const kind = error instanceof Error ? error.name : typeof error;
  console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "import.send_failed", import: importId, kind }));
  const check = "Check get_import_status for it before you try again: it shows any rows that were imported anyway.";
  try {
    await withTenant(ctx, routerEnv, "write", (db) => markImportFailed(db, importId));
  } catch {
    // The database didn't answer either, so the import couldn't be marked; the answer doesn't claim it was.
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "import.mark_failed_error", import: importId }));
    return errorResult(`Import \`${importId}\` couldn't be queued. ${check}`);
  }
  return errorResult(`Import \`${importId}\` couldn't be queued, so it was marked failed. ${check}`);
}
