import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { findProduct } from "../inventory/products";
import { withTenant } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { productInput } from "./inputs";
import { ProductOutput, describeProduct, readProductView } from "./product-view";
import { IN_COMPANY_CURRENCY, answer, failedCallResult } from "./results";

// One product: its stock, its levels, its other names and what each supplier charges for it.

const NAME = "get_product";
const TITLE = "Show one product";

const GetProductInput = z.strictObject({ product: productInput });

/** Registers `get_product`, for everyone in the company. */
export function registerGetProduct(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Shows everything about one product: how much is in stock and on order, how fast it goes, its reorder and target " +
        "levels, its other names, and what each supplier charges for it. For what went in and out use list_stock_movements. " +
        IN_COMPANY_CURRENCY,
      inputSchema: GetProductInput,
      outputSchema: ProductOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ product }) => {
      try {
        const view = await withTenant(ctx, "read", async (db) => readProductView(db, (await findProduct(db, product)).code));
        return answer(describeProduct(view), view);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
