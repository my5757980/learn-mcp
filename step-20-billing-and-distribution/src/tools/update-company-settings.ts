import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { OrderOutcomeUnknownError } from "../sales/db";
import { CURRENCIES, type SavedSettings, THRESHOLD_PATTERN, monthName, saveSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SettingsOutput, describeSettings, settingsView } from "./get-company-settings";
import { errorResult, failedCallResult, formatMoney, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";
import { confirm, confirmationInput } from "../security/confirm";

// Changes the caller's company's settings (FR-023 to FR-025; contracts/mcp-tools.md). Only an admin
// can: the role is the one the /mcp guard read from D1 on this request, so a demotion shows on the
// next call. The company and the person who made the change come from the verified token, never
// from an argument. Saving the same values twice leaves the same settings, so the tool is
// idempotent, but it overwrites values, so it is destructive.

const NAME = "update_company_settings";
const TITLE = "Change company settings";

const CURRENCY_ERROR = `currency must be one of ${CURRENCIES.join(", ")}`;
const MONTH_ERROR = "fiscal_year_start must be a month number, a whole number from 1 (January) to 12 (December)";
const THRESHOLD_ERROR =
  'sales_threshold must be an amount above 0, as text with up to 12 digits and up to 2 decimals, such as "10000" or ' +
  '"2500.50", or null to clear it';

// Strict: an argument the tool doesn't have, such as org_id, is refused instead of silently dropped.
export const UpdateCompanySettingsInput = z
  .strictObject({
    currency: z
      .enum(CURRENCIES, { error: CURRENCY_ERROR })
      .optional()
      .describe(
        `The currency the company's prices are really in: ${CURRENCIES.join(", ")}. Only the label on amounts changes; nothing is converted.`,
      ),
    fiscal_year_start: z
      .int({ error: MONTH_ERROR })
      .min(1, { error: MONTH_ERROR })
      .max(12, { error: MONTH_ERROR })
      .optional()
      .describe("The month the fiscal year starts: 1 (January) to 12 (December)."),
    sales_threshold: z
      .string({ error: THRESHOLD_ERROR })
      .regex(THRESHOLD_PATTERN, { error: THRESHOLD_ERROR })
      // Above zero: at least one digit that isn't 0.
      .refine((amount) => /[1-9]/.test(amount), { error: THRESHOLD_ERROR })
      .nullable()
      .optional()
      .describe(
        'Orders whose total is at or above this amount are marked large in list_orders: text with up to two decimals, such as "10000". null clears it.',
      ),
    // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
    confirmation: confirmationInput,
  })
  .refine(
    (input) => input.currency !== undefined || input.fiscal_year_start !== undefined || input.sales_threshold !== undefined,
    { error: "Give at least one of currency, fiscal_year_start or sales_threshold." },
  );

export const UpdateCompanySettingsOutput = SettingsOutput.extend({
  changed: z.array(z.string()).describe("The fields whose value changed. Empty when they already had these values."),
});

/** Registers `update_company_settings`, which only an admin of the caller's company may use. */
export function registerUpdateCompanySettings(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Changes one or more of this company's settings. Only an admin can. Changing the currency changes only the " +
        "label on amounts: nothing is converted, so set it to the currency the company's prices are really in. " +
        "Setting `sales_threshold` marks larger orders in `list_orders`, and `null` clears it. Confirm the new values " +
        "with the person before calling.",
      inputSchema: UpdateCompanySettingsInput,
      outputSchema: UpdateCompanySettingsOutput,
      // It overwrites values, so destructive; the same call twice leaves the same settings, so
      // idempotent. Only the company's own data, so not open world (SC-014).
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ currency, fiscal_year_start, sales_threshold, confirmation }, extra) => {
      // Step 11: the change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Refused before any database work.
      if (ctx.role !== "admin") return errorResult(needsAdmin("change this company's settings", ctx.role));
      // Step 16: the settings are everyone's in the company, so the person confirms the change first.
      const change = { currency, fiscal_year_start, sales_threshold };
      const confirmed = await confirm(extra, ctx, { tool: NAME, args: change, confirmation, word: "CHANGE", summary: plannedChange(change) });
      if (!confirmed.confirmed) return confirmed.result;
      try {
        const saved = await saveSettings(ctx, env, change);
        return {
          content: [{ type: "text", text: summarize(saved) }],
          structuredContent: { ...settingsView(saved.settings), changed: saved.changed },
        };
      } catch (error) {
        // The answer to COMMIT was lost, so the save may or may not have happened. Unlike an order,
        // saving the same values again is harmless, so the message says to check or simply retry.
        if (error instanceof OrderOutcomeUnknownError) {
          return errorResult(
            "The sales database stopped answering while the settings were being saved, so they may or may not have " +
              `been saved. Call get_company_settings to check, or send the same change again. (ref ${error.reference})`,
          );
        }
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** Step 16: the change a call asks for, in words, for the confirmation. */
function plannedChange(change: { currency?: string | undefined; fiscal_year_start?: number | undefined; sales_threshold?: string | null | undefined }): string {
  const parts: string[] = [];
  if (change.currency !== undefined) parts.push(`the currency label to ${change.currency} (amounts are not converted)`);
  if (change.fiscal_year_start !== undefined) parts.push(`the start of the fiscal year to ${monthName(change.fiscal_year_start)}`);
  if (change.sales_threshold !== undefined) {
    parts.push(change.sales_threshold === null ? "no sales threshold" : `the sales threshold to ${change.sales_threshold}`);
  }
  return `This changes this company's settings, for everyone in it: ${parts.join(", ")}.`;
}

/** The text summary: what changed, from what, and what it means; or that nothing did. */
function summarize({ before, settings, changed }: SavedSettings): string {
  if (changed.length === 0) return `Nothing changed: those are already this company's settings (${describeSettings(settings)}).`;
  const parts = changed.map((field) => {
    if (field === "currency") {
      return `Currency: ${settings.currency} (was ${before.currency}). Amounts are now labelled ${settings.currency}; nothing was converted.`;
    }
    if (field === "fiscal_year_start") {
      return `Fiscal year starts in ${monthName(settings.fiscal_year_start)} (was ${monthName(before.fiscal_year_start)}).`;
    }
    const was = before.sales_threshold === null ? "was not set" : `was ${formatMoney(before.sales_threshold, before.currency)}`;
    return settings.sales_threshold === null
      ? `Sales threshold cleared (${was}). No order is marked large now.`
      : `Sales threshold: ${formatMoney(settings.sales_threshold, settings.currency)} (${was}). Larger orders are now marked in list_orders.`;
  });
  return `Saved. ${parts.join(" ")}`;
}
