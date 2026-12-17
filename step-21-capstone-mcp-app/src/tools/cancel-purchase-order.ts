import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cancelOrder, checkMove } from "../inventory/orders";
import { OrderCardOutput } from "../screens/order-card";
import { confirm, confirmationInput, spend } from "../security/confirm";
import { formatMoney } from "../shared/money";
import { ORDER_STATUS_WORDS } from "../shared/order-rules";
import { MAX_TEXT, asData } from "../shared/text";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { orderNumberInput, textInput } from "./inputs";
import { orderAnswer, snapshotOf } from "./order-view";
import { failedCallResult, needsManager } from "./results";

// Cancels an order that isn't finished, with a reason that stays in its history. It can't be undone, so the manager
// confirms it. What has come from the order already stays in stock.

const NAME = "cancel_purchase_order";
const TITLE = "Cancel a purchase order";

const CancelPurchaseOrderInput = z.strictObject({
  order_number: orderNumberInput,
  reason: textInput("reason", MAX_TEXT.note).describe("Why it is cancelled, in the person's words. Ask if they didn't say."),
  confirmation: confirmationInput,
});

/** Registers `cancel_purchase_order`, for managers only. */
export function registerCancelPurchaseOrder(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Cancels a purchase order that isn't finished, or turns one down that waits for approval, with a reason. Managers only, " +
        "and it asks the person to confirm first, because it can't be undone. Goods that came already stay in stock. The " +
        "supplier isn't told: the person does that.",
      inputSchema: CancelPurchaseOrderInput,
      outputSchema: OrderCardOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["order-card"].uri } },
    },
    async ({ order_number, reason, confirmation }, extra) => {
      if (ctx.role !== "manager") return needsManager("cancel orders", ctx.role);
      try {
        const { order, currency } = await withTenant(ctx, "read", async (db) => {
          const snapshot = await snapshotOf(db, order_number);
          checkMove("cancel", snapshot.order);
          return snapshot;
        });
        const sent = order.status === "sent" || order.status === "partly_received";
        const confirmed = await confirm(extra, ctx, {
          tool: NAME,
          args: { order_number, reason },
          confirmation,
          word: "CANCEL ORDER",
          summary:
            `This cancels purchase order ${order_number} to ${asData(order.supplier.name)} for ${formatMoney(order.total, currency)}, ` +
            `which is ${ORDER_STATUS_WORDS[order.status]}. Reason: ${asData(reason)}. It can't be undone.` +
            (sent ? " The supplier has the order already, so they must be told." : ""),
        });
        if (!confirmed.confirmed) return confirmed.result;
        const snapshot = await withTenant(ctx, "write", async (db) => {
          await spend(db, confirmed.id);
          await cancelOrder(db, ctx, order_number, reason);
          return snapshotOf(db, order_number);
        });
        return await orderAnswer(ctx, snapshot, [sent ? "Cancelled. The supplier has the order already, so tell them." : "Cancelled."]);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
