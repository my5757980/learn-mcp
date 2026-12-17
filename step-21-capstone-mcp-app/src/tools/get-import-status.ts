import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { asData } from "../shared/text";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { ImportOutput, contentOf, describeFailed, readImport, viewOf } from "./import-view";
import { cursorInput } from "./inputs";
import { answer, errorResult, failedCallResult, needsManager } from "./results";

// How an import is going, or how it went: rows done, failed and waiting, and why each failed row failed.

const NAME = "get_import_status";
const TITLE = "How an import went";

const NUMBER = "import_number must be the import's number, a whole number such as 3";

const GetImportStatusInput = z.strictObject({
  import_number: z
    .int({ error: NUMBER })
    .min(1, { error: NUMBER })
    .max(2_000_000_000, { error: NUMBER })
    .optional()
    .describe("The import's number, such as 3. Leave it out for the last one."),
  cursor: cursorInput.optional(),
});

/** Registers `get_import_status`, for managers only. */
export function registerGetImportStatus(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Shows how an import that was started with import_from_csv is going: how many rows are done, failed and still waiting, " +
        "and which rows failed and why. Managers only. To put failed rows right, import them again as a list of their own.",
      inputSchema: GetImportStatusInput,
      outputSchema: ImportOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ import_number, cursor }) => {
      if (ctx.role !== "manager") return needsManager("see imports", ctx.role);
      try {
        const found = await withTenant(ctx, "read", (db) => readImport(db, import_number, cursor));
        if (found === undefined) {
          return errorResult(import_number === undefined ? "Nothing has been imported yet." : `There is no import ${import_number} here.`);
        }
        const view = await viewOf(ctx, found);
        const content = contentOf(view.kind, view.rows, view.supplier?.name ?? null);
        const counts = `${view.done} done, ${view.failed} failed, ${view.waiting} waiting`;
        const text = [
          `Import ${view.import_number}, a list of ${content}, started by ${asData(view.started_by)} at ${view.started_at}: ${counts}. ${stateOf(view.waiting, found.progress.old)}`,
          ...describeFailed(view.failed_rows),
          ...(view.next_cursor === undefined ? [] : ["More rows failed: call again with next_cursor."]),
        ];
        return answer(text.join("\n"), view);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** Whether there is still something to wait for. */
function stateOf(waiting: number, old: boolean): string {
  if (waiting === 0) return "It is finished.";
  if (!old) return "It is still being worked through. Look again in a moment.";
  // The dead-letter queue's own last try failed too, so nobody will come back to these rows (OBSERVABILITY.md).
  return "The waiting rows were given up more than an hour after the start, and nothing of them was saved. Import them again.";
}
