import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type StockRow, countStock, listStock } from "../inventory/stock";
import { findSupplier } from "../inventory/suppliers";
import { type StockTable, StockTableOutput } from "../screens/stock-table";
import { STOCK_WORDS } from "../shared/stock-rules";
import { MAX_TEXT, asData, countOf } from "../shared/text";
import { formatQuantity, quantityOf } from "../shared/units";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { cursorInput, supplierInput, textInput } from "./inputs";
import { IN_COMPANY_CURRENCY, answer, failedCallResult } from "./results";

// What is in stock, what is low and what has run out, as a table. The most urgent products come first. The screen
// loads its next pages by calling this same tool, as the signed-in person.

const NAME = "show_stock";
const TITLE = "Show the stock";

/** Enough for a screen, and small enough for a model to read. */
const PER_PAGE = 25;

const ShowStockInput = z.strictObject({
  search: textInput("search", 100).optional().describe("Words to look for in names, other names, codes and categories. All of them must match."),
  level: z
    .enum(["all", "low", "out"], { error: "level must be all, low or out" })
    .default("all")
    .describe("all (the default), low (at or below the reorder level, with what has run out) or out (nothing left)."),
  category: textInput("category", MAX_TEXT.categoryName).optional().describe("Only this category, by its exact name."),
  supplier: supplierInput.optional().describe("Only products that this supplier sells: its number as text, or its exact name."),
  include_retired: z
    .boolean({ error: "include_retired must be true or false" })
    .default(false)
    .describe("Also show products that are no longer kept."),
  cursor: cursorInput.optional(),
});

/** Registers `show_stock`, for everyone in the company. */
export function registerShowStock(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Shows the stock as a table: what is there, what is low, what has run out, what is already on order and about how " +
        'many days are left. Use it for questions such as "what is in stock", "what is low" or "do we have rice". For one ' +
        "product's prices and levels use get_product, to order use open_reorder_form, and for trends, money or an overview " +
        "use show_inventory_dashboard. " +
        IN_COMPANY_CURRENCY,
      inputSchema: ShowStockInput,
      outputSchema: StockTableOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["stock-table"].uri } },
    },
    async ({ cursor, ...query }) => {
      try {
        const result = await withTenant(ctx, "read", async (db) => {
          const supplier = query.supplier === undefined ? undefined : await findSupplier(db, query.supplier);
          const filter = {
            search: query.search,
            level: query.level,
            category: query.category,
            supplierNumber: supplier?.number,
            includeRetired: query.include_retired,
          };
          const { currency } = await readSettings(db);
          const counts = await countStock(db, filter);
          const { rows, next } = await listStock(db, filter, { cursor, limit: PER_PAGE });
          return { currency, ...counts, rows, query, ...(next === undefined ? {} : { next_cursor: next }) };
        });
        return answer(summarize(result), result);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** One product in a line: how much, how urgent, what is coming, how long it lasts. */
export function describeStock(row: StockRow): string {
  const facts = [quantityOf(row.on_hand, row.unit)];
  if (row.status !== "ok") {
    facts.push(STOCK_WORDS[row.status] + (row.reorder_level === null ? "" : ` (reorder at ${formatQuantity(row.reorder_level)})`));
  }
  if (row.on_order > 0) facts.push(`${formatQuantity(row.on_order)} on order`);
  if (row.status !== "out" && row.days_left !== null) facts.push(`about ${countOf(row.days_left, "day")} left`);
  if (!row.active) facts.push("retired");
  return `${row.code} ${asData(row.name)}: ${facts.join(", ")}`;
}

function summarize(result: StockTable): string {
  const { products, low, out, rows, query } = result;
  if (rows.length === 0) {
    if (products === 0) return "No product matches. Try other words, or leave the search out to see everything.";
    const where = `(${countOf(products, "product")} looked at)`;
    return query.level === "out" ? `Nothing has run out ${where}.` : `Nothing is low ${where}.`;
  }
  const lines = [`${countOf(products, "product")}: ${out} out of stock, ${low} low.`, ...rows.map(describeStock)];
  if (result.next_cursor !== undefined) lines.push("More follow: call again with the same arguments and next_cursor.");
  return lines.join("\n");
}
