import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { recordOpening } from "../inventory/movements";
import { addProduct, checkQuantity } from "../inventory/products";
import { findActiveSupplier, savePrices } from "../inventory/suppliers";
import { MAX_TEXT } from "../shared/text";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { priceInput, supplierInput, textInput, unitInput, zeroOrMoreInput } from "./inputs";
import { ProductOutput, describeProduct, readProductView } from "./product-view";
import { IN_COMPANY_CURRENCY, answer, failedCallResult, needsManager } from "./results";

// Adds one product to the catalog, with its opening stock and its usual supplier's price if they are known. For
// managers only. A whole catalog goes through import_from_csv.

const NAME = "add_product";
const TITLE = "Add a product";

const CODE_ERROR = "code must start with a letter or a digit and have at most 24 letters, digits, dots, hyphens or underscores";

export const codeInput = z
  .string({ error: CODE_ERROR })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,23}$/, { error: CODE_ERROR });

const OTHER_NAMES = "other_names must be a list of at most 10 names";
export const otherNamesInput = z
  .array(textInput("each of other_names", MAX_TEXT.productName), { error: OTHER_NAMES })
  .max(10, { error: OTHER_NAMES });

const AddProductInput = z
  .strictObject({
    name: textInput("name", MAX_TEXT.productName).describe("The product's name with its size, such as Basmati rice 5 kg."),
    unit: unitInput,
    code: codeInput.optional().describe("The company's own code for it, if it has one. Leave it out and one is made, such as P-0007."),
    category: textInput("category", MAX_TEXT.categoryName)
      .optional()
      .describe("The group it belongs to, such as Rice and flour. A new name makes a new category."),
    other_names: otherNamesInput.optional().describe('Other names people here use for it, such as ["chawal"].'),
    reorder_level: zeroOrMoreInput("reorder_level").optional().describe("At this much or less it counts as low."),
    target_level: zeroOrMoreInput("target_level")
      .optional()
      .describe("How much there should be after an order arrives. Left out, it is twice the reorder level."),
    supplier: supplierInput.optional().describe("Who it is usually bought from: the supplier's number as text, or its exact name."),
    unit_price: priceInput("unit_price").optional().describe('What that supplier charges for one, as text such as "2150" or "99.50".'),
    opening_stock: zeroOrMoreInput("opening_stock").optional().describe("How much there is right now."),
  })
  .refine((input) => input.unit_price === undefined || input.supplier !== undefined, {
    error: "unit_price needs supplier: a price is what one supplier charges.",
  });

/** Registers `add_product`, for managers only. */
export function registerAddProduct(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Adds one product to this company's catalog, with how much there is now. Managers only. The unit can't be changed " +
        "later, because the stock is counted in it, so ask if it isn't clear. For many products use import_from_csv. " +
        IN_COMPANY_CURRENCY,
      inputSchema: AddProductInput,
      outputSchema: ProductOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ supplier, unit_price, opening_stock, ...product }) => {
      if (ctx.role !== "manager") return needsManager("add products", ctx.role);
      try {
        const view = await withTenant(ctx, "write", async (db) => {
          const code = await addProduct(db, { ...product, usual_supplier: supplier });
          if (supplier !== undefined && unit_price !== undefined) {
            await savePrices(db, (await findActiveSupplier(db, supplier)).number, [{ code, unit_price }]);
          }
          if (opening_stock !== undefined && opening_stock > 0) {
            checkQuantity({ code, name: product.name, unit: product.unit }, opening_stock, "opening_stock");
            await recordOpening(db, ctx, code, opening_stock);
          }
          return readProductView(db, code);
        });
        return answer(`Added. ${describeProduct(view)}`, view);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
