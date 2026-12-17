import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createOrder } from "../inventory/orders";
import { OrderCardOutput } from "../screens/order-card";
import { MAX_ORDER_LINES } from "../shared/order-rules";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { noteInput, priceInput, productInput, quantityInput, supplierInput } from "./inputs";
import { orderAnswer, snapshotOf } from "./order-view";
import { IN_COMPANY_CURRENCY, failedCallResult } from "./results";

// Makes a purchase order to one supplier. Anyone here may: the company's approval limit and its saved prices decide
// whether a manager has to say yes first (src/inventory/orders.ts). Nothing is sent to the supplier.

const NAME = "create_purchase_order";
const TITLE = "Make a purchase order";

const LINES = `lines must list 1 to ${MAX_ORDER_LINES} products, each with product and quantity`;

const CreatePurchaseOrderInput = z.strictObject({
  supplier: supplierInput,
  lines: z
    .array(
      z.strictObject({
        product: productInput,
        quantity: quantityInput().describe("How much to order, in the product's unit."),
        unit_price: priceInput("unit_price")
          .optional()
          .describe("Leave it out to use the supplier's saved price. Give it only when the person said another price: the order then waits for a manager."),
      }),
      { error: LINES },
    )
    .min(1, { error: LINES })
    .max(MAX_ORDER_LINES, { error: LINES })
    .describe("What to order, each product once."),
  note: noteInput.optional().describe("Anything to remember about this order. The supplier doesn't see it."),
});

/** Registers `create_purchase_order`, for everyone in the company. */
export function registerCreatePurchaseOrder(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Makes a purchase order to one supplier, when the person has said the products and quantities, and shows it as a card. " +
        "If they want suggestions, or haven't said how much, use open_reorder_form. An order above the company's approval " +
        "limit, or at another price than the saved one, waits for a manager. Nothing is sent to the supplier: the card has a " +
        "WhatsApp message that the person sends. " +
        IN_COMPANY_CURRENCY,
      inputSchema: CreatePurchaseOrderInput,
      outputSchema: OrderCardOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["order-card"].uri } },
    },
    async (order) => {
      try {
        const { snapshot, notices } = await withTenant(ctx, "write", async (db) => {
          const made = await createOrder(db, ctx, order);
          return { snapshot: await snapshotOf(db, made.number), notices: made.notices };
        });
        return await orderAnswer(ctx, snapshot, notices);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
