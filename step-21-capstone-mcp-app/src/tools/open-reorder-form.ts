import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { findActiveProducts } from "../inventory/products";
import { type ReorderLine, suggestOrders } from "../inventory/reorder";
import { findActiveSupplier } from "../inventory/suppliers";
import { type ReorderForm, ReorderFormOutput } from "../screens/reorder-form";
import { formatMoney, orderTotal } from "../shared/money";
import { MAX_ORDER_LINES } from "../shared/order-rules";
import { STOCK_WORDS } from "../shared/stock-rules";
import { asData, countOf } from "../shared/text";
import { formatQuantity, quantityOf } from "../shared/units";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { describeLimit } from "./get-company";
import { productInput, supplierInput } from "./inputs";
import { IN_COMPANY_CURRENCY, answer, failedCallResult } from "./results";

// Opens a form with what to order, by supplier, filled in from the stock. It changes nothing: the form makes the order
// with create_purchase_order, which checks everything again.

const NAME = "open_reorder_form";
const TITLE = "Open the reorder form";

/** The most products on the form. The most urgent ones come first. */
const MOST_PRODUCTS = 60;

const PRODUCTS = `products must list 1 to ${MAX_ORDER_LINES} products`;

const OpenReorderFormInput = z.strictObject({
  supplier: supplierInput.optional().describe("Only what this supplier sells: its number as text, or its exact name."),
  products: z
    .array(productInput, { error: PRODUCTS })
    .min(1, { error: PRODUCTS })
    .max(MAX_ORDER_LINES, { error: PRODUCTS })
    .optional()
    .describe("Exactly these products, whether or not they are low. Leave it out for everything that is low or has run out."),
});

/** Registers `open_reorder_form`, for everyone in the company. */
export function registerOpenReorderForm(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Opens a form with what to order, by supplier, with suggested quantities and the saved prices: the person changes the " +
        'quantities and makes the orders there. Use it when they ask "what should I order" or want to order without saying every ' +
        "product and quantity. Without arguments it has everything that is low or has run out. Don't call " +
        "create_purchase_order for an order the person is making in the form. " +
        IN_COMPANY_CURRENCY,
      inputSchema: OpenReorderFormInput,
      outputSchema: ReorderFormOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["reorder-form"].uri } },
    },
    async ({ supplier, products }) => {
      try {
        const result = await withTenant(ctx, "read", async (db) => {
          const settings = await readSettings(db);
          const supplierNumber = supplier === undefined ? undefined : (await findActiveSupplier(db, supplier)).number;
          const codes = products === undefined ? undefined : (await findActiveProducts(db, products)).map((product) => product.code);
          return { ...settings, ...(await suggestOrders(db, { supplierNumber, codes, limit: MOST_PRODUCTS })) };
        });
        return answer(summarize(result), result);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** The form in words, for clients that show none: what to order from whom, and how to do it in the chat. */
function summarize(result: ReorderForm): string {
  const { currency, groups, without_supplier } = result;
  if (groups.length === 0 && without_supplier.length === 0) return "Nothing needs an order: nothing is low that isn't on its way already.";
  const lines: string[] = [];
  for (const { supplier, lines: products } of groups) {
    const total = orderTotal(
      products.flatMap((line) => (line.suggested !== null && line.unit_price !== null ? [{ quantity: line.suggested, unit_price: line.unit_price }] : [])),
    );
    const facts = [
      countOf(products.length, "product"),
      // Nothing to add up when none of them has a price and a quantity.
      ...(/[1-9]/.test(total) ? [`about ${formatMoney(total, currency)}`] : []),
      ...(/[1-9]/.test(supplier.minimum_order) ? [`smallest order ${formatMoney(supplier.minimum_order, currency)}`] : []),
    ];
    lines.push(
      `From ${supplier.number} ${asData(supplier.name)} (${facts.join(", ")}):`,
      ...products.map((line) => describeLine(line, currency)),
    );
  }
  if (without_supplier.length > 0) {
    lines.push("No supplier is saved for these, so a manager sets one with update_product or set_supplier_prices first:");
    lines.push(...without_supplier.map((line) => describeLine(line, currency)));
  }
  if (result.more) lines.push("More products need an order: these are the most urgent ones.");
  lines.push(describeLimit(result));
  if (groups.length > 0) {
    lines.push("Without the form: agree the quantities with the person, then call create_purchase_order once for each supplier.");
  }
  return lines.join("\n");
}

function describeLine(line: ReorderLine, currency: string): string {
  const facts = [
    `${quantityOf(line.on_hand, line.unit)} left (${STOCK_WORDS[line.status]})`,
    ...(line.on_order > 0 ? [`${formatQuantity(line.on_order)} on its way`] : []),
    line.suggested === null ? "no target, so ask how much" : `order ${quantityOf(line.suggested, line.unit)}`,
    line.unit_price === null ? "no saved price" : `at ${formatMoney(line.unit_price, currency)}`,
  ];
  return `${line.code} ${asData(line.name)}: ${facts.join(", ")}`;
}
