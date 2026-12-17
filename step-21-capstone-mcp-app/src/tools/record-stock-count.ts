import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { recordCount } from "../inventory/movements";
import { stockOf } from "../inventory/stock";
import { asData, countOf } from "../shared/text";
import { changeOf, quantityOf } from "../shared/units";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { noteInput, productInput, zeroOrMoreInput } from "./inputs";
import { RecordedOutput, levelOf, withLevels } from "./record-stock-movements";
import { answer, failedCallResult } from "./results";

// Records what somebody counted on the shelf. The server works out the difference. For a small shop this can be the
// only thing it records: a count once a week tells what went since the last one.

const NAME = "record_stock_count";
const TITLE = "Record a stock count";

const LINES = "lines must list 1 to 100 products, each with product and counted";

const RecordStockCountInput = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        product: productInput,
        counted: zeroOrMoreInput("counted").describe("How much was on the shelf, in the product's unit. 0 for none."),
      }),
      { error: LINES },
    )
    .min(1, { error: LINES })
    .max(100, { error: LINES })
    .describe("Each product that was counted, once. Leave out what wasn't counted."),
  note: noteInput.optional().describe("Anything to remember about this count."),
});

const RecordStockCountOutput = z.object({
  lines: z.array(RecordedOutput),
  different: z.int().describe("How many products had another quantity than expected."),
});

/** Registers `record_stock_count`, for everyone in the company. */
export function registerRecordStockCount(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Records how much of each product somebody counted on the shelf, for up to 100 products. Give the number found, not " +
        "the difference: the server works that out and sets the stock to what was counted. A weekly count is enough for a " +
        "shop that doesn't record every sale. Products that weren't counted are left as they are. For a long list use " +
        "import_from_csv.",
      inputSchema: RecordStockCountInput,
      outputSchema: RecordStockCountOutput,
      // Counting the same again records a difference of zero.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ lines, note }) => {
      try {
        const recorded = await withTenant(ctx, "write", async (db) => {
          const done = await recordCount(db, ctx, lines, note);
          return withLevels(done, await stockOf(db, done.map((line) => line.product.code)));
        });
        const different = recorded.filter((line) => line.change !== 0).length;
        const text = recorded.map((line) => {
          const difference =
            line.change === 0 ? "as expected" : `${changeOf(line.change, line.unit)} from the ${quantityOf(line.before, line.unit)} expected`;
          return `${line.code} ${asData(line.name)}: ${quantityOf(line.after, line.unit)}, ${difference}${levelOf(line)}`;
        });
        const outcome = different === 0 ? "Everything was as expected." : `${different} had another quantity than expected.`;
        return answer([`Counted ${countOf(recorded.length, "product")}. ${outcome}`, ...text].join("\n"), { lines: recorded, different });
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
