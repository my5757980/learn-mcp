import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { dayAfter, markSent } from "../inventory/orders";
import { OrderCardOutput } from "../screens/order-card";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { dayInput, orderNumberInput } from "./inputs";
import { orderAnswer, snapshotOf } from "./order-view";
import { failedCallResult } from "./results";

// Records that the person sent an approved order to its supplier, and when the goods should come. The server sends
// nothing itself, so this is the person's word.

const NAME = "mark_order_sent";
const TITLE = "Mark an order as sent";

const MarkOrderSentInput = z.strictObject({
  order_number: orderNumberInput,
  expected_on: dayInput("expected_on")
    .refine((day) => day >= dayAfter(-1), { error: "expected_on can't be in the past" })
    .refine((day) => day <= dayAfter(366), { error: "expected_on must be within a year" })
    .optional()
    .describe("The day the supplier promised, as YYYY-MM-DD. Left out, it is today plus their usual delivery time."),
});

/** Registers `mark_order_sent`, for everyone in the company. */
export function registerMarkOrderSent(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Records that the person has sent an approved order to its supplier, and the day the goods should come. Use it only after " +
        "they say they sent it: this tool sends nothing. For an order that was sent before, it records the supplier's new day.",
      inputSchema: MarkOrderSentInput,
      outputSchema: OrderCardOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["order-card"].uri } },
    },
    async ({ order_number, expected_on }) => {
      try {
        const { snapshot, newDateOnly } = await withTenant(ctx, "write", async (db) => ({
          ...(await markSent(db, ctx, order_number, expected_on)),
          snapshot: await snapshotOf(db, order_number),
        }));
        const day = snapshot.order.expected_on;
        const notice = newDateOnly
          ? `Saved the new day: ${day}.`
          : day === null
            ? "Marked as sent. No day is known for the goods: when the supplier gives one, call again with expected_on."
            : `Marked as sent. The goods should come on ${day}.`;
        return await orderAnswer(ctx, snapshot, [notice]);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
