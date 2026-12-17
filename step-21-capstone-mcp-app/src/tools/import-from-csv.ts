import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MAX_CSV_LENGTH, MAX_ROWS, readList } from "../imports/csv";
import { IMPORT_KINDS, type ImportKind } from "../imports/kinds";
import { queueImport } from "../imports/queue";
import { problemWith } from "../imports/rows";
import { saveImport } from "../imports/store";
import { findActiveSupplier } from "../inventory/suppliers";
import { confirm, confirmationInput, spend } from "../security/confirm";
import { countOf } from "../shared/text";
import { UNITS, UNIT_HINT } from "../shared/units";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { ImportOutput, contentOf, describeFailed, readImport, viewOf } from "./import-view";
import { supplierInput } from "./inputs";
import { answer, errorResult, failedCallResult, needsManager } from "./results";

// Starts an import: a whole catalog, one supplier's price list, or a stock count. For managers only, and the person
// confirms it first. The call checks what the list alone can show, saves the rows and queues them; src/imports/
// consumer.ts works through them in the background.

const NAME = "import_from_csv";
const TITLE = "Import a list";

const KIND = `kind must be one of ${IMPORT_KINDS.join(", ")}`;
const CSV = `csv must be the list as text, at most ${MAX_CSV_LENGTH.toLocaleString("en-US")} characters`;

const ImportFromCsvInput = z
  .strictObject({
    kind: z
      .enum(IMPORT_KINDS, { error: KIND })
      .describe(
        "What the list holds, which decides its columns. products: products that aren't in the catalog yet, with the columns " +
          "name and unit, and those of code, category, other_names (; between two), reorder_level, target_level, supplier, " +
          "unit_price and opening_stock that are known. supplier_prices: product and unit_price. stock_count: product and counted.",
      ),
    csv: z
      .string({ error: CSV })
      .min(1, { error: CSV })
      .max(MAX_CSV_LENGTH, { error: CSV })
      .describe(
        "The list: first a line with the column names, then one line for each row, with double quotes around a value that " +
          `holds a comma. A unit is one of ${UNITS.join(", ")}. ${UNIT_HINT}`,
      ),
    supplier: supplierInput.optional().describe("For supplier_prices, and only then: whose prices they are, by number as text or exact name."),
    confirmation: confirmationInput,
  })
  .refine((input) => (input.kind === "supplier_prices") === (input.supplier !== undefined), {
    error: "supplier_prices needs supplier, the one whose prices they are. The other kinds don't take it: there a supplier is a column.",
  });

/** Registers `import_from_csv`, for managers only. */
export function registerImportFromCsv(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        `Adds many new products, saves a supplier's price list or records a long stock count, from one list of up to ${MAX_ROWS.toLocaleString("en-US")} ` +
        "rows. Managers only. Use it for a file, a pasted table or a photo of a list: write down what it says as CSV, and leave " +
        "out what you can't read. Suppliers that products name must be there first (add_supplier). It asks the person to confirm " +
        "and then works in the background; a row that can't be used doesn't stop the others. get_import_status tells how it went.",
      inputSchema: ImportFromCsvInput,
      outputSchema: ImportOutput,
      // It replaces the prices that were there, and sets the stock to what was counted.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ confirmation, ...list }, extra) => {
      if (ctx.role !== "manager") return needsManager("import lists", ctx.role);
      try {
        const { header, layout, rows } = readList(list.kind, list.csv);
        const checked = rows.map((row) => ({ ...row, problem: problemWith(list.kind, layout, row.given) }));
        const usable = checked.filter((row) => row.problem === undefined);
        const unusable = checked.flatMap(({ line, problem }) => (problem === undefined ? [] : [{ line, reason: problem }]));
        if (usable.length === 0) return errorResult(["None of the rows can be used, so nothing was imported.", ...first(unusable)].join("\n"));

        const { supplier: ref } = list;
        const supplier = ref === undefined ? null : await withTenant(ctx, "read", (db) => findActiveSupplier(db, ref));
        const summary = [effectOf(list.kind, usable.length, supplier?.name ?? null), ...leftOut(unusable)].join("\n");
        const asked = await confirm(extra, ctx, { tool: NAME, args: list, confirmation, word: "IMPORT", summary });
        if (!asked.confirmed) return asked.result;

        const started = await withTenant(ctx, "write", async (db) => {
          await spend(db, asked.id);
          const number = await saveImport(db, ctx, { kind: list.kind, header, supplierNumber: supplier?.number ?? null, rows: checked });
          const read = await readImport(db, number);
          // Last, because nothing is saved when the queue doesn't take the pieces.
          await queueImport(ctx, number, usable);
          return read!;
        });
        const view = await viewOf(ctx, started);
        const text = [
          `Import ${view.import_number} has started: ${contentOf(view.kind, view.waiting, supplier?.name ?? null)}, worked through in the background. ` +
            `In about a minute get_import_status shows how it went.`,
          ...leftOut(unusable),
        ];
        return answer(text.join("\n"), view);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** What the person agrees to. */
function effectOf(kind: ImportKind, count: number, supplier: string | null): string {
  const content = contentOf(kind, count, supplier);
  switch (kind) {
    case "products":
      return `This adds ${content} to the catalog.`;
    case "supplier_prices":
      return `This saves ${content}. New orders use them from then on.`;
    case "stock_count":
      return `This sets the stock of ${content} to what the list says.`;
  }
}

/** How many of the problems an answer spells out. get_import_status shows the rest. */
const SHOWN = 5;

function first(unusable: { line: number; reason: string }[]): string[] {
  const more = unusable.length - SHOWN;
  return [...describeFailed(unusable.slice(0, SHOWN)), ...(more > 0 ? [`And ${more} more.`] : [])];
}

function leftOut(unusable: { line: number; reason: string }[]): string[] {
  return unusable.length === 0 ? [] : [`${countOf(unusable.length, "row")} can't be used and will be left out.`, ...first(unusable)];
}
