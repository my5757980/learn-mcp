import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { addSupplier } from "../inventory/suppliers";
import { CURRENCIES } from "../shared/money";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { textInput } from "./inputs";
import { IN_COMPANY_CURRENCY, answer, failedCallResult, needsManager } from "./results";
import { SUPPLIER_FIELDS, SUPPLIER_NAME_MAX, SupplierOutput, describeSupplier } from "./supplier-view";

// Adds a supplier, for managers only: who the company buys from is the company's decision, and the phone number is
// where its orders go.

const NAME = "add_supplier";
const TITLE = "Add a supplier";

const AddSupplierInput = z.strictObject({
  name: textInput("name", SUPPLIER_NAME_MAX).describe("The supplier's name, as people here call them."),
  phone: SUPPLIER_FIELDS.phone.optional(),
  delivery_days: SUPPLIER_FIELDS.delivery_days.optional(),
  minimum_order: SUPPLIER_FIELDS.minimum_order.optional(),
  payment_days: SUPPLIER_FIELDS.payment_days.optional(),
  note: SUPPLIER_FIELDS.note.optional(),
});

const AddSupplierOutput = SupplierOutput.extend({ currency: z.enum(CURRENCIES) });

/** Registers `add_supplier`, for managers only. */
export function registerAddSupplier(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Adds someone this company buys from: their phone, how long they take to deliver, the smallest order they accept and " +
        "how long they wait for their money. Managers only. Save their prices next, with set_supplier_prices. " +
        IN_COMPANY_CURRENCY,
      inputSchema: AddSupplierInput,
      outputSchema: AddSupplierOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (details) => {
      if (ctx.role !== "manager") return needsManager("add suppliers", ctx.role);
      try {
        const supplier = await withTenant(ctx, "write", async (db) => {
          const { currency } = await readSettings(db);
          return { ...(await addSupplier(db, details)), currency };
        });
        return answer(`Added. ${describeSupplier(supplier, supplier.currency)}`, supplier);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
