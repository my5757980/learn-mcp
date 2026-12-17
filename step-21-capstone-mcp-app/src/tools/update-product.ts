import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { updateProduct } from "../inventory/products";
import { MAX_TEXT } from "../shared/text";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { otherNamesInput } from "./add-product";
import { productInput, supplierInput, textInput, zeroOrMoreInput } from "./inputs";
import { ProductOutput, describeProduct, readProductView } from "./product-view";
import { answer, failedCallResult, needsManager } from "./results";

// Changes a product's name, category, other names, levels or usual supplier, or retires it. For managers only. The
// code and the unit never change, because the history counts in them, and the stock changes only by a movement.

const NAME = "update_product";
const TITLE = "Change a product";

const UpdateProductInput = z
  .strictObject({
    product: productInput,
    name: textInput("name", MAX_TEXT.productName).optional().describe("A new name."),
    category: textInput("category", MAX_TEXT.categoryName).nullable().optional().describe("Another category, or null for none."),
    other_names: otherNamesInput
      .optional()
      .describe("All its other names: this list replaces the one there. An empty list removes them."),
    reorder_level: zeroOrMoreInput("reorder_level").nullable().optional().describe("At this much or less it counts as low. null for never."),
    target_level: zeroOrMoreInput("target_level")
      .nullable()
      .optional()
      .describe("How much there should be after an order arrives. null for no target."),
    usual_supplier: supplierInput
      .nullable()
      .optional()
      .describe("Who it is usually bought from: number as text, or exact name. null for nobody."),
    active: z
      .boolean({ error: "active must be true or false" })
      .optional()
      .describe("false retires it: it leaves the lists and its history stays. true brings it back."),
  })
  .refine(({ product: _product, ...changes }) => Object.values(changes).some((value) => value !== undefined), {
    error: "Give at least one thing to change.",
  });

/** Registers `update_product`, for managers only. */
export function registerUpdateProduct(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Changes a product: its name, category, other names, reorder level, target level or usual supplier, or retires it. " +
        "Managers only. It never changes how much is in stock: for that use record_stock_movements or record_stock_count. " +
        "For a supplier's price use set_supplier_prices.",
      inputSchema: UpdateProductInput,
      outputSchema: ProductOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ product, ...changes }) => {
      if (ctx.role !== "manager") return needsManager("change products", ctx.role);
      try {
        const view = await withTenant(ctx, "write", async (db) => readProductView(db, await updateProduct(db, product, changes)));
        return answer(`Saved. ${describeProduct(view)}`, view);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
