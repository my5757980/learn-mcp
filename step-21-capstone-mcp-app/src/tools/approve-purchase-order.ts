import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { approveOrder, checkMove, readOrder } from "../inventory/orders";
import { OrderCardOutput } from "../screens/order-card";
import { confirm, confirmationInput, spend } from "../security/confirm";
import { formatMoney } from "../shared/money";
import { asData, countOf } from "../shared/text";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { orderNumberInput } from "./inputs";
import { orderAnswer, snapshotOf } from "./order-view";
import { failedCallResult, needsManager } from "./results";

// A manager's yes to an order that waits for one. It commits the company's money, so the person confirms it, whatever
// the model was told: by the form of a client that has one, or in a second call.

const NAME = "approve_purchase_order";
const TITLE = "Approve a purchase order";

const ApprovePurchaseOrderInput = z.strictObject({ order_number: orderNumberInput, confirmation: confirmationInput });

/** Registers `approve_purchase_order`, for managers only. */
export function registerApprovePurchaseOrder(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Approves a purchase order that waits for a manager, so it can be sent to the supplier. Managers only, and only when the " +
        "person asked for it: it commits the company's money, and asks them to confirm first. It approves one order at a time.",
      inputSchema: ApprovePurchaseOrderInput,
      outputSchema: OrderCardOutput,
      // Not destructive: nothing is overwritten, and an approved order can still be cancelled.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["order-card"].uri } },
    },
    async ({ order_number, confirmation }, extra) => {
      if (ctx.role !== "manager") return needsManager("approve orders", ctx.role);
      try {
        // First whether it can be approved at all, so nobody is asked about an order that is finished.
        const { order, currency } = await withTenant(ctx, "read", (db) => checkedOrder(db, order_number));
        const confirmed = await confirm(extra, ctx, {
          tool: NAME,
          args: { order_number },
          confirmation,
          word: "APPROVE",
          summary:
            `This approves purchase order ${order_number} to ${asData(order.supplier.name)}: ${countOf(order.lines.length, "product")} ` +
            `for ${formatMoney(order.total, currency)}. It waits because: ${order.history[0]?.note ?? "it needs an approval."}`,
        });
        if (!confirmed.confirmed) return confirmed.result;
        const snapshot = await withTenant(ctx, "write", async (db) => {
          await spend(db, confirmed.id);
          await approveOrder(db, ctx, order_number);
          return snapshotOf(db, order_number);
        });
        return await orderAnswer(ctx, snapshot, ["Approved."]);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** The order, if it can be approved now. */
async function checkedOrder(db: Parameters<typeof readOrder>[0], orderNumber: number) {
  const order = await readOrder(db, orderNumber);
  checkMove("approve", order);
  return { order, currency: (await readSettings(db)).currency };
}
