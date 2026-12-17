import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { OrderCardOutput } from "../screens/order-card";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { orderNumberInput } from "./inputs";
import { orderAnswer, snapshotOf } from "./order-view";
import { IN_COMPANY_CURRENCY, failedCallResult } from "./results";

// Shows one purchase order as a card.

const NAME = "show_purchase_order";
const TITLE = "Show a purchase order";

const ShowPurchaseOrderInput = z.strictObject({ order_number: orderNumberInput });

/** Registers `show_purchase_order`, for everyone in the company. */
export function registerShowPurchaseOrder(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Shows one purchase order as a card: what was ordered at which price, where it stands, what has come and what hasn't, " +
        "who did what and when, and the WhatsApp message for the supplier once it is approved. Without a number, find it with " +
        "list_purchase_orders first. " +
        IN_COMPANY_CURRENCY,
      inputSchema: ShowPurchaseOrderInput,
      outputSchema: OrderCardOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["order-card"].uri } },
    },
    async ({ order_number }) => {
      try {
        return await orderAnswer(ctx, await withTenant(ctx, "read", (db) => snapshotOf(db, order_number)));
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
