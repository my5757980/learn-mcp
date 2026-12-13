import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { userState } from "../state/user-state-client";
import type { TenantContext } from "../tenant";
import { DraftViewOutput, draftText, draftUnreachableResult, loadDraftView } from "./draft-view";
import { IN_COMPANY_CURRENCY, failedCallResult } from "./results";

// Step 11: shows the person's draft order (FR-008; contracts/mcp-tools.md). It only reads, so it
// never counts against the change limit, and viewing never restarts the draft's 24 hours.

const NAME = "view_draft";
const TITLE = "Show the draft order";

/** Registers `view_draft`, for every member of the caller's company. */
export function registerViewDraft(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Shows this person's draft order: the customer, each line with today's catalog name and price, and an " +
        "estimated total. Prices are fixed only when the draft is sent with submit_draft. " +
        IN_COMPANY_CURRENCY,
      // No arguments, and strict, so an argument such as a person or a company is refused.
      inputSchema: z.strictObject({}),
      outputSchema: DraftViewOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      let draft: Awaited<ReturnType<ReturnType<typeof userState>["getDraft"]>>;
      try {
        draft = await userState(ctx).getDraft();
      } catch (error) {
        return draftUnreachableResult(NAME, ctx, error, "Your draft couldn't be read just now. Try again in a few seconds.");
      }
      try {
        const view = await loadDraftView(ctx, draft);
        return { content: [{ type: "text" as const, text: draftText(view) }], structuredContent: { draft: view } };
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}
