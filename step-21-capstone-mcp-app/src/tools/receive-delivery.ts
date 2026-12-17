import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type Order, receiveDelivery } from "../inventory/orders";
import { OrderCardOutput } from "../screens/order-card";
import { MAX_ORDER_LINES } from "../shared/order-rules";
import { asData } from "../shared/text";
import { quantityOf } from "../shared/units";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { noteInput, orderNumberInput, productInput, quantityInput } from "./inputs";
import { orderAnswer, snapshotOf } from "./order-view";
import { failedCallResult } from "./results";

// Records goods that came for a purchase order: the order and the stock change together. Each delivery of an order has
// a number, so the same one sent twice, by a double click or a retry, is recorded once.

const NAME = "receive_delivery";
const TITLE = "Receive a delivery";

const LINES = `lines must list 1 to ${MAX_ORDER_LINES} products, each with product and quantity`;
const DELIVERY = "delivery_number must be a whole number from 1: next_delivery on the order's card";

const ReceiveDeliveryInput = z.strictObject({
  order_number: orderNumberInput,
  delivery_number: z
    .int({ error: DELIVERY })
    .min(1, { error: DELIVERY })
    .max(1000, { error: DELIVERY })
    .describe("Which delivery of this order it is: 1 for the first. The order's card shows the next one as next_delivery."),
  lines: z
    .array(z.strictObject({ product: productInput, quantity: quantityInput().describe("How much came, in the product's unit.") }), { error: LINES })
    .min(1, { error: LINES })
    .max(MAX_ORDER_LINES, { error: LINES })
    .optional()
    .describe("What came. Leave it out only when the person says that everything still expected came."),
  note: noteInput.optional().describe("Anything to remember about this delivery, such as a torn bag."),
});

/** Registers `receive_delivery`, for everyone in the company. */
export function registerReceiveDelivery(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Records goods that came for a purchase order: it adds them to the stock and shows what is still expected. Give what came, " +
        "or leave lines out when everything came. Never more than was ordered: an extra goes in with record_stock_movements " +
        "(reason bought). Sending the same delivery number again adds nothing.",
      inputSchema: ReceiveDeliveryInput,
      outputSchema: OrderCardOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["order-card"].uri } },
    },
    async ({ order_number, delivery_number, lines, note }) => {
      try {
        const { snapshot, repeated } = await withTenant(ctx, "write", async (db) => ({
          ...(await receiveDelivery(db, ctx, order_number, { number: delivery_number, lines, note })),
          snapshot: await snapshotOf(db, order_number),
        }));
        const notice = repeated
          ? `Delivery ${delivery_number} was recorded before, so nothing was added again.`
          : `Delivery ${delivery_number} is recorded, and its goods are in stock. ${whatIsLeft(snapshot.order)}`;
        return await orderAnswer(ctx, snapshot, [notice]);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** What should still come, in words. */
function whatIsLeft(order: Order): string {
  const left = order.lines.filter((line) => line.expected > 0);
  if (left.length === 0) return "Everything on the order has come.";
  return `Still expected: ${left.map((line) => `${quantityOf(line.expected, line.unit)} of ${line.code} ${asData(line.name)}`).join(", ")}.`;
}
