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
    async ({ product_codes }) => {
      // The change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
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
