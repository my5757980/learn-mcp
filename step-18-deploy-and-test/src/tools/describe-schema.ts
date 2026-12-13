import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { type SchemaInfo, describeSchema } from "../sales/schema-info";
import { withTenant } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { asData, errorResult, failedCallResult } from "./results";

// Describes the sales database for the caller's company (FR-015; contracts/mcp-tools.md): the
// tables, columns, keys and rules from the catalog, and the company's own row counts and dates.

const NAME = "describe_schema";
const TITLE = "Describe the sales database";

export const DescribeSchemaInput = z.strictObject({});

export const SchemaInfoSchema = z.object({
  company_first_order: z.string().nullable().describe("The company's first order date, YYYY-MM-DD. Null when it has no orders."),
  company_last_order: z.string().nullable().describe("The company's last order date, YYYY-MM-DD. Null when it has no orders."),
  tables: z
    .array(
      z.object({
        table: z.string().describe("The table, with its schema, such as public.orders."),
        purpose: z.string().describe("What the table holds, from its comment in the database."),
        rows_in_your_company: z.number().describe("How many rows this company has in the table."),
        columns: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
        primary_key: z.array(z.string()),
        foreign_keys: z.array(z.object({ columns: z.array(z.string()), references: z.string(), referenced_columns: z.array(z.string()) })),
        unique: z.array(z.array(z.string())),
        checks: z.array(z.string()).describe("The CHECK rules, as Postgres prints them."),
      }),
    )
    .describe("Every table in the public and staging schemas."),
});

/** Registers `describe_schema`, for every member of the caller's company (FR-022). */
export function registerDescribeSchema(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      // Step 17: the last sentence comes from the manual eval (M05), where claude.ai read this schema and
      // listed orders instead of calling compare_designs for "where do the spreadsheet and database differ?".
      description:
        "Describes this company's sales database: every table (the five business tables, customers, categories, " +
        "products, orders and order_items, and in the staging schema the original spreadsheet, its " +
        "first-normal-form copy and the log of conflicting values the migrations resolved); each table's columns, " +
        "primary key, foreign keys and rules; how many rows the company has " +
        "in each table; and the dates of its first and last order. Use it when someone asks how the sales data is " +
        "organized, or what a table or column means. Use it also to learn which months have data before answering " +
        'about "last month". To find where the old spreadsheet and the normalized tables give different numbers, ' +
        "and why, use compare_designs instead.",
      inputSchema: DescribeSchemaInput,
      outputSchema: SchemaInfoSchema,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const info = await withTenant(ctx, env, "read", describeSchema);
        return { content: [{ type: "text", text: summarize(info) }], structuredContent: info };
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** The text summary: the dates, then one line per table with its purpose, rows, columns and key. */
function summarize(info: SchemaInfo): string {
  const dates =
    info.company_first_order === null
      ? "This company has no orders yet."
      : `This company's orders run from ${info.company_first_order} to ${info.company_last_order}.`;
  const lines = info.tables.map((table) => {
    const keys = table.foreign_keys.map((key) => `(${key.columns.join(", ")}) -> ${key.references}`);
    return (
      `- ${table.table}, ${table.rows_in_your_company} rows: ${asData(table.purpose)} ` +
      `Columns: ${table.columns.map((column) => column.name).join(", ")}. ` +
      `Primary key (${table.primary_key.join(", ")}).${keys.length > 0 ? ` Foreign keys: ${keys.join("; ")}.` : ""}`
    );
  });
  return [`The sales database has ${info.tables.length} tables. ${dates}`, ...lines].join("\n");
}
