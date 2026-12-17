import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { listSuppliers } from "../inventory/suppliers";
import { readCursor, writeCursor } from "../shared/cursor";
import { CURRENCIES } from "../shared/money";
import { countOf } from "../shared/text";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { cursorInput } from "./inputs";
import { IN_COMPANY_CURRENCY, answer, failedCallResult } from "./results";
import { SupplierOutput, describeSupplier } from "./supplier-view";

// The suppliers, by number, with how many products each has a price for and how many orders are open.

const NAME = "list_suppliers";
const TITLE = "List the suppliers";
const PER_PAGE = 25;

const ListSuppliersInput = z.strictObject({
  include_retired: z
    .boolean({ error: "include_retired must be true or false" })
    .default(false)
    .describe("Also list suppliers the company no longer buys from."),
  cursor: cursorInput.optional(),
});

const ListSuppliersOutput = z.object({
  currency: z.enum(CURRENCIES),
  suppliers: z.array(
    SupplierOutput.extend({
      products: z.int().describe("How many products they have a saved price for."),
      open_orders: z.int().describe("How many orders to them aren't finished."),
    }),
  ),
  next_cursor: z.string().optional().describe("Present only when more suppliers follow."),
});

/** Where a page ended: the last supplier's number. */
const SupplierPosition = z.tuple([z.int().min(0)]);

/** Registers `list_suppliers`, for everyone in the company. */
export function registerListSuppliers(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Lists who this company buys from: phone, how long they take to deliver, the smallest order they accept, how long " +
        "they wait for their money, and how many orders to them are open. For one supplier's prices use get_supplier. " +
        IN_COMPANY_CURRENCY,
      inputSchema: ListSuppliersInput,
      outputSchema: ListSuppliersOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ include_retired, cursor }) => {
      try {
        const [after] = cursor === undefined ? [0] : readCursor(cursor, SupplierPosition);
        const { currency, found } = await withTenant(ctx, "read", async (db) => ({
          currency: (await readSettings(db)).currency,
          found: await listSuppliers(db, { includeRetired: include_retired, after, limit: PER_PAGE }),
        }));
        const suppliers = found.slice(0, PER_PAGE);
        const next = found.length > PER_PAGE ? writeCursor([suppliers.at(-1)!.number]) : undefined;
        const lines = suppliers.map(
          (supplier) =>
            `${describeSupplier(supplier, currency)}, ${countOf(supplier.products, "priced product")}, ${countOf(supplier.open_orders, "open order")}`,
        );
        if (suppliers.length === 0) lines.push("No suppliers yet. A manager can add one with add_supplier.");
        if (next !== undefined) lines.push("More follow: call again with next_cursor.");
        return answer(lines.join("\n"), { currency, suppliers, ...(next === undefined ? {} : { next_cursor: next }) });
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
