import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { updateSupplier } from "../inventory/suppliers";
import { CURRENCIES } from "../shared/money";
import { withTenant } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { supplierInput, textInput } from "./inputs";
import { IN_COMPANY_CURRENCY, answer, failedCallResult, needsManager } from "./results";
import { SUPPLIER_FIELDS, SUPPLIER_NAME_MAX, SupplierOutput, describeSupplier } from "./supplier-view";

// Changes a supplier's details, or retires them. For managers only.

const NAME = "update_supplier";
const TITLE = "Change a supplier";

const UpdateSupplierInput = z
  .strictObject({
    supplier: supplierInput,
    name: textInput("name", SUPPLIER_NAME_MAX).optional().describe("A new name."),
    phone: SUPPLIER_FIELDS.phone.nullable().optional().describe("Another WhatsApp or phone number, or null for none."),
    delivery_days: SUPPLIER_FIELDS.delivery_days.nullable().optional().describe("How many days they usually take, or null when nobody knows."),
    minimum_order: SUPPLIER_FIELDS.minimum_order.optional(),
    payment_days: SUPPLIER_FIELDS.payment_days.optional(),
    note: SUPPLIER_FIELDS.note.nullable().optional().describe("Another note in place of the old one, or null for none."),
    active: z
      .boolean({ error: "active must be true or false" })
      .optional()
      .describe("false retires them: no new orders, and their history stays. true brings them back."),
  })
  .refine(({ supplier: _supplier, ...changes }) => Object.values(changes).some((value) => value !== undefined), {
    error: "Give at least one thing to change.",
  });

const UpdateSupplierOutput = SupplierOutput.extend({ currency: z.enum(CURRENCIES) });

/** Registers `update_supplier`, for managers only. */
export function registerUpdateSupplier(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Changes a supplier's name, phone, delivery time, smallest order, payment terms or note, or retires them. Managers " +
        "only. Leave a field out to keep it; null clears the phone, the delivery time or the note. For prices use " +
        "set_supplier_prices. " +
        IN_COMPANY_CURRENCY,
      inputSchema: UpdateSupplierInput,
      outputSchema: UpdateSupplierOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ supplier: ref, ...changes }) => {
      if (ctx.role !== "manager") return needsManager("change suppliers", ctx.role);
      try {
        const supplier = await withTenant(ctx, "write", async (db) => {
          const { currency } = await readSettings(db);
          return { ...(await updateSupplier(db, ref, changes)), currency };
        });
        return answer(`Saved. ${describeSupplier(supplier, supplier.currency)}`, supplier);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
