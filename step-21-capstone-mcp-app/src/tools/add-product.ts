import type { McpServer } from "@modelcontextprotocol/server";
import { addProducts } from "../inventory/new-products";
import { findActiveSupplier } from "../inventory/suppliers";
import { Refusal } from "../refusal";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { newProductInput } from "./inputs";
import { ProductOutput, describeProduct, readProductView } from "./product-view";
import { IN_COMPANY_CURRENCY, answer, failedCallResult, needsManager } from "./results";

// Adds one product to the catalog, with its opening stock and its usual supplier's price if they are known. For
// managers only. A whole catalog goes through import_from_csv.

const NAME = "add_product";
const TITLE = "Add a product";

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
      inputSchema: newProductInput,
      outputSchema: ProductOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (product) => {
      if (ctx.role !== "manager") return needsManager("add products", ctx.role);
      try {
        const view = await withTenant(ctx, "write", async (db) => {
          // Looked for here too, because this refusal names the close ones.
          if (product.supplier !== undefined) await findActiveSupplier(db, product.supplier);
          const [added] = await addProducts(db, ctx, [product]);
          if (added!.problem !== undefined) throw new Refusal(`${added!.problem} Nothing was changed.`);
          return readProductView(db, added!.code);
        });
        return answer(`Added. ${describeProduct(view)}`, view);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
