import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { readParts } from "../inventory/dashboard";
import { type Dashboard, DashboardOutput, type DashboardPart } from "../screens/dashboard";
import { DEFAULT_DAYS, MAX_PARTS, PARTS, PART_NAMES } from "../shared/dashboard-parts";
import { asData } from "../shared/text";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { IN_COMPANY_CURRENCY, answer, failedCallResult } from "./results";

// A dashboard made for one question: the model picks the parts that answer it, and the server fills them from the
// caller's company. The input is only part names and a number of days, so nothing a person typed reaches a query.

const NAME = "show_inventory_dashboard";
const TITLE = "Inventory dashboard";

const PARTS_ERROR = `parts must name 1 to ${MAX_PARTS} of: ${PART_NAMES.join(", ")}`;
const DAYS_ERROR = "days must be a whole number from 7 to 180";

const ShowInventoryDashboardInput = z.strictObject({
  parts: z
    .array(z.enum(PART_NAMES, { error: PARTS_ERROR }), { error: PARTS_ERROR })
    .min(1, { error: PARTS_ERROR })
    .max(MAX_PARTS, { error: PARTS_ERROR })
    .refine((parts) => new Set(parts).size === parts.length, { error: "Name each part only once." })
    .describe(
      `The parts that answer the question, in the order to show them. ${PART_NAMES.map((name) => `${name}: ${PARTS[name]}`).join(". ")}.`,
    ),
  days: z
    .int({ error: DAYS_ERROR })
    .min(7, { error: DAYS_ERROR })
    .max(180, { error: DAYS_ERROR })
    .default(DEFAULT_DAYS)
    .describe("How many days back, for what moved, what didn't, what came in and what was lost. The other parts show right now."),
});

/** Registers `show_inventory_dashboard`, for everyone in the company. */
export function registerShowInventoryDashboard(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        `Shows a dashboard made of the parts you choose, 1 to ${MAX_PARTS}: only the ones the question needs. Use it for an ` +
        'overview ("how are we doing"), for money ("where is our money stuck", "who do we buy most from"), for trends ("what ' +
        'sells most") and for losses. To look products up, or for all that is low, use show_stock; to order, use ' +
        "open_reorder_form. " +
        IN_COMPANY_CURRENCY,
      inputSchema: ShowInventoryDashboardInput,
      outputSchema: DashboardOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS.dashboard.uri } },
    },
    async ({ parts, days }) => {
      try {
        const dashboard = await withTenant(ctx, "read", async (db): Promise<Dashboard> => {
          const { currency } = await readSettings(db);
          return { currency, days, parts: await readParts(db, parts, { days, currency }) };
        });
        // What the model chose, so the evaluation can be checked in clients that don't show a call's arguments.
        console.log(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "dashboard.shown", parts, days }));
        return answer(dashboard.parts.map(describePart).join("\n\n"), dashboard);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** A part in words, for clients that show no screen. Names from the company's data are quoted. */
function describePart(part: DashboardPart): string {
  const head = `${part.title}. ${part.about}.`;
  switch (part.shape) {
    case "figures":
      return [head, ...part.figures.map(({ label, value, note }) => `${label}: ${value}${note === undefined ? "" : ` (${note})`}`)].join("\n");
    case "bars":
      if (part.bars.length === 0) return `${head} ${part.empty}`;
      return [head, ...part.bars.map(({ label, value, note }) => `${asData(label)}: ${value}${note === undefined ? "" : ` (${note})`}`)].join("\n");
    case "table":
      if (part.rows.length === 0) return `${head} ${part.empty}`;
      return [
        `${head} Columns: ${part.columns.map((column) => column.label).join(" | ")}`,
        ...part.rows.map(({ cells }) => cells.map((cell, index) => (part.columns[index]?.number ? cell : asData(cell))).join(" | ")),
      ].join("\n");
  }
}
