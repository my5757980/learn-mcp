import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MAX_LINES, PRODUCT_CODE_PATTERN, PRODUCT_ERROR } from "../shared/order-rules";
import { userState } from "../state/user-state-client";
import type { TenantContext } from "../tenant";
import {
  DRAFT_BEING_SENT,
  DraftChangedOutput,
  clearedText,
  draftUnreachableResult,
  loadDraftView,
  notShownSentence,
  withSentence,
} from "./draft-view";
import { errorResult, failedCallResult } from "./results";
import { refuseOverLimit } from "./write-limit";
import { confirm, confirmationInput } from "../security/confirm";
import type { Draft } from "../state/draft";

// Step 11: clears the person's draft order, or some of its lines (FR-009; contracts/mcp-tools.md).

const NAME = "clear_draft";
const TITLE = "Clear the draft order";

const ClearDraftInput = z.strictObject({
  product_codes: z
    .array(z.string({ error: PRODUCT_ERROR }).regex(PRODUCT_CODE_PATTERN, { error: PRODUCT_ERROR }), {
      error: "product_codes must be a list of product codes, such as [\"P-01\"]",
    })
    .min(1, { error: `product_codes: give 1 to ${MAX_LINES} product codes, or leave it out to clear the whole draft` })
    .max(MAX_LINES, { error: `product_codes: give 1 to ${MAX_LINES} product codes` })
    .refine((codes) => new Set(codes).size === codes.length, { error: "product_codes: name each product once" })
    .optional()
    .describe("The products to remove from the draft. Leave it out to clear the whole draft, customer included."),
  // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
  confirmation: confirmationInput,
});

/** Registers `clear_draft`, for every member of the caller's company. */
export function registerClearDraft(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Clears this person's draft order, or only the products named. Confirm with the person before clearing " +
        "the whole draft. The answer lists what was removed, so it can be added back with add_to_draft.",
      inputSchema: ClearDraftInput,
      outputSchema: DraftChangedOutput,
      // It removes what the person built, so destructive. Clearing twice leaves the same draft.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ product_codes, confirmation }, extra) => {
      // The change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Step 16: clearing deletes lines, so the person confirms first, whenever there is something to delete.
      // A draft the object can't read counts as an object that can't be reached: nothing is changed.
      let summary: string | null;
      try {
        summary = clearingSummary(await userState(ctx).getDraft(), product_codes);
      } catch (error) {
        return draftUnreachableResult(NAME, ctx, error, "Your draft couldn't be reached just now, so nothing was changed. Try again in a few seconds.");
      }
      if (summary !== null) {
        const confirmed = await confirm(extra, ctx, { tool: NAME, args: { product_codes }, confirmation, word: "CLEAR", summary });
        if (!confirmed.confirmed) return confirmed.result;
      }
      let result: Awaited<ReturnType<ReturnType<typeof userState>["clearFromDraft"]>>;
      try {
        result = await userState(ctx).clearFromDraft(product_codes);
      } catch (error) {
        return draftUnreachableResult(NAME, ctx, error, "Your draft couldn't be reached just now, so nothing was changed. Try again in a few seconds.");
      }
      if (!result.ok) return errorResult(DRAFT_BEING_SENT);
      try {
        const view = await loadDraftView(ctx, result.draft);
        return {
          content: [{ type: "text" as const, text: clearedText(result.changes, product_codes === undefined, view) }],
          structuredContent: { draft: view, changes: result.changes },
        };
      } catch (error) {
        return withSentence(failedCallResult(NAME, ctx, error), notShownSentence(result.changes));
      }
    },
  );
}

/** Step 16: what clearing would delete, in words for the confirmation, or null when it deletes nothing. */
function clearingSummary(draft: Draft | null, codes: string[] | undefined): string | null {
  if (draft === null) return null;
  if (!Array.isArray(draft.lines)) throw new TypeError("The stored draft can't be read.");
  if (codes === undefined) {
    if (draft.lines.length === 0 && draft.customer_id === null) return null;
    const lines = draft.lines.length === 1 ? "1 line" : `${draft.lines.length} lines`;
    const customer = draft.customer_id === null ? "" : ` and customer ${draft.customer_id}`;
    return `This clears your whole draft order: ${lines}${customer}. A cleared draft can't be brought back.`;
  }
  const going = draft.lines.filter((line) => codes.includes(line.product_code)).map((line) => `${line.product_code} (${line.quantity})`);
  return going.length === 0 ? null : `This removes ${going.join(", ")} from your draft order.`;
}
