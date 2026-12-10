import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { CURRENCIES, type CompanySettings, monthName, readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { failedCallResult, formatMoney } from "./results";

// Shows the caller's company's settings (FR-021, FR-022; contracts/mcp-tools.md): the currency its
// amounts are labelled with, the month its fiscal year starts, and its sales threshold. Any member
// can read them. The company comes from the verified token, never from an argument, and the values
// come from the company's cached copy or its own database (src/tenancy/settings.ts).

const NAME = "get_company_settings";
const TITLE = "Company settings";

/** The reminder both settings tools give: the currency is a label, and nothing is converted. */
export const NOTHING_CONVERTED = "Amounts are shown in this currency. Nothing is converted.";

// Strict: the tool takes no arguments, so any argument at all is refused.
export const GetCompanySettingsInput = z.strictObject({});

/** The settings as both settings tools show them. */
export const SettingsOutput = z.object({
  currency: z.enum(CURRENCIES).describe("The currency every amount is shown in. Nothing is converted."),
  fiscal_year_start: z.int().min(1).max(12).describe("The month the fiscal year starts: 1 (January) to 12 (December)."),
  fiscal_year_start_name: z.string().describe("That month's name, such as July."),
  sales_threshold: z
    .string()
    .nullable()
    .describe("Orders whose total is at or above this, with two decimals, are marked large in list_orders. Null when not set."),
  note: z.string().describe("A reminder that amounts are never converted."),
});
export type SettingsView = z.infer<typeof SettingsOutput>;

/** The stored settings, as the tools show them. */
export function settingsView(settings: CompanySettings): SettingsView {
  return {
    currency: settings.currency,
    fiscal_year_start: settings.fiscal_year_start,
    fiscal_year_start_name: monthName(settings.fiscal_year_start),
    sales_threshold: settings.sales_threshold,
    note: NOTHING_CONVERTED,
  };
}

/** The settings in a sentence, such as "currency PKR, fiscal year starts in July, no sales threshold set". */
export function describeSettings(settings: CompanySettings): string {
  const threshold =
    settings.sales_threshold === null
      ? "no sales threshold set"
      : `sales threshold ${formatMoney(settings.sales_threshold, settings.currency)}`;
  return `currency ${settings.currency}, fiscal year starts in ${monthName(settings.fiscal_year_start)}, ${threshold}`;
}

/** Registers `get_company_settings`, for every member of the caller's company. */
export function registerGetCompanySettings(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Shows this company's settings: the currency its amounts are in, the month its fiscal year starts, and the " +
        "sales threshold at or above which an order counts as large. Any member can read them.",
      inputSchema: GetCompanySettingsInput,
      outputSchema: SettingsOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const settings = await readSettings(ctx, env);
        const text = `This company's settings: ${describeSettings(settings)}. Amounts are shown in this currency; nothing is converted.`;
        return { content: [{ type: "text", text }], structuredContent: settingsView(settings) };
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
