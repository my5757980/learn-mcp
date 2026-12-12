import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { describeDraft, missingFromCompany } from "../sales/drafts";
import { MAX_LINES } from "../shared/order-rules";
import { userState } from "../state/user-state-client";
import { withTenant } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { CreateOrderInput } from "./create-order";
import {
  DRAFT_BEING_SENT,
  DraftChangedOutput,
  addedText,
  draftUnreachableResult,
  loadDraftView,
  notShownSentence,
  withSentence,
} from "./draft-view";
import { IN_COMPANY_CURRENCY, errorResult, failedCallResult } from "./results";
import { refuseOverLimit } from "./write-limit";
import { confirm, confirmationInput } from "../security/confirm";
import type { Draft } from "../state/draft";

// Step 11: builds the person's draft order over several messages (FR-007; contracts/mcp-tools.md).
// The draft lives in the person's own object, found from the verified token, so no argument names
// a person, a company or an object. The customer and products are checked in the company's own data
// before the draft changes, with create_order's own rules and wording.

const NAME = "add_to_draft";
const TITLE = "Add to the draft order";

// create_order's own fields, so a draft can always become an order: the same customer numbers, and
// lines with the same codes, quantities and "each product once" rule. Strict, as there: an argument
// the tool doesn't have, such as a company, a person or a price, is refused.
const AddToDraftInput = z
  .strictObject({
    customer_id: CreateOrderInput.shape.customer_id
      .optional()
      .describe("The customer's number, as list_orders shows it. It replaces the draft's customer."),
    lines: CreateOrderInput.shape.lines
      .optional()
      .describe(
        `Lines to add: 1 to ${MAX_LINES}, each a product code and a quantity, each product once. ` +
          "A product already in the draft gets the new quantity.",
      ),
    // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
    confirmation: confirmationInput,
  })
  .refine((input) => input.customer_id !== undefined || input.lines !== undefined, {
    error: "Nothing to add: give a customer_id, lines, or both.",
  });

/** Registers `add_to_draft`, for every member of the caller's company. */
export function registerAddToDraft(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Adds to this person's draft order, which is kept between messages until it is sent with submit_draft " +
        "or cleared. Set the customer, add lines of product code and quantity (1 to 1,000), or both. A product " +
        `already in the draft gets the new quantity. A draft holds at most ${MAX_LINES} lines, each product once. ` +
        "Customers and products are checked against this company's own data, and the prices are the catalog's " +
        "when the draft is sent. Use it when the person builds an order over several messages; for an order " +
        "given all at once, create_order is enough. " +
        IN_COMPANY_CURRENCY,
      inputSchema: AddToDraftInput,
      outputSchema: DraftChangedOutput,
      // It may replace the customer or a quantity, so it is destructive, as update_company_settings
      // is; the answer gives the old values, so a mistake can be undone. The same call twice leaves
      // the same draft, so it is idempotent. Only the company's own data, so not open world.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ customer_id, lines, confirmation }, extra) => {
      // The change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // 1. The customer and products must be this company's own, before the draft changes.
      let missing: Awaited<ReturnType<typeof missingFromCompany>>;
      try {
        missing = await withTenant(ctx, env, "read", async (db) =>
          missingFromCompany(db, await describeDraft(db, { customer_id: customer_id ?? null, lines: lines ?? [] })),
        );
      } catch (error) {
        return withSentence(failedCallResult(NAME, ctx, error), "The draft wasn't changed.");
      }
      if (missing !== undefined) return errorResult(`${missing.message} The draft wasn't changed.`);

      // Step 16: a quantity already in the draft, or its customer, would be overwritten, so the person
      // confirms that first. Adding new lines asks nothing.
      // A draft the object can't read counts as an object that can't be reached: nothing is changed.
      let overwrites: string[];
      try {
        overwrites = overwritesIn(await userState(ctx).getDraft(), customer_id, lines);
      } catch (error) {
        return draftUnreachableResult(NAME, ctx, error, "Your draft couldn't be reached just now, so nothing was changed. Try again in a few seconds.");
      }
      if (overwrites.length > 0) {
        const confirmed = await confirm(extra, ctx, {
          tool: NAME,
          args: { customer_id, lines },
          confirmation,
          word: "REPLACE",
          summary: `This changes what is already in your draft order: ${overwrites.join("; ")}.`,
        });
        if (!confirmed.confirmed) return confirmed.result;
      }

      // 2. The change, in the person's own object, which keeps the 20-line total.
      let result: Awaited<ReturnType<ReturnType<typeof userState>["addToDraft"]>>;
      try {
        result = await userState(ctx).addToDraft({ customer_id, lines });
      } catch (error) {
        return draftUnreachableResult(NAME, ctx, error, "Your draft couldn't be reached just now, so nothing was changed. Try again in a few seconds.");
      }
      if (!result.ok) {
        if (result.reason === "sending") return errorResult(DRAFT_BEING_SENT);
        const products = result.adding === 1 ? "1 new product" : `${result.adding} new products`;
        return errorResult(
          `The draft has ${result.current} lines and this adds ${products}; a draft holds at most ${MAX_LINES}. ` +
            "Send it with submit_draft, or clear some lines first. The draft wasn't changed.",
        );
      }

      // 3. The whole draft as it is now. The change is already saved, and the same call again
      // changes nothing more, so if the names can't be read, the answer says so and a retry is safe.
      try {
        const view = await loadDraftView(ctx, result.draft);
        return { content: [{ type: "text" as const, text: addedText(result.changes, view) }], structuredContent: { draft: view, changes: result.changes } };
      } catch (error) {
        return withSentence(failedCallResult(NAME, ctx, error), notShownSentence(result.changes));
      }
    },
  );
}

/** Step 16: what an addition would overwrite in the draft, in words: a changed customer or quantity. */
function overwritesIn(
  draft: Draft | null,
  customerId: number | undefined,
  lines: { product_code: string; quantity: number }[] | undefined,
): string[] {
  if (draft === null) return [];
  if (!Array.isArray(draft.lines)) throw new TypeError("The stored draft can't be read.");
  const changes: string[] = [];
  if (customerId !== undefined && draft.customer_id !== null && draft.customer_id !== customerId) {
    changes.push(`customer ${draft.customer_id} becomes customer ${customerId}`);
  }
  for (const line of lines ?? []) {
    const held = draft.lines.find((kept) => kept.product_code === line.product_code);
    if (held !== undefined && held.quantity !== line.quantity) changes.push(`${line.product_code} goes from ${held.quantity} to ${line.quantity}`);
  }
  return changes;
}
