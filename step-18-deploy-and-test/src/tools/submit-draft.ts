import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { DatabaseUnavailableError } from "../sales/db";
import { NotFoundError } from "../sales/orders";
import { todayUtc } from "../sales/periods";
import type { DraftLine } from "../state/draft";
import type { BeginResult } from "../state/user-state";
import { userState } from "../state/user-state-client";
import { TenantSetupError } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import {
  CreateOrderInput,
  CreatedOrderOutput,
  type SavedOrder,
  failedOrderResult,
  futureDateRefusal,
  saveOrder,
  savedOrderResult,
} from "./create-order";
import { draftUnreachableResult, logStateUnreachable, withSentence } from "./draft-view";
import { IN_COMPANY_CURRENCY, type LogScope, type ToolResult, errorResult } from "./results";
import { refuseOverLimit } from "./write-limit";

// Step 11: sends the person's draft as a real order (FR-010 to FR-012; contracts/mcp-tools.md;
// research R10). The order is recorded by create_order's own steps, so a draft becomes exactly the
// order create_order would record. The draft is cleared only after the order is saved, and the
// person's object lets only one send run at a time.

const NAME = "submit_draft";
const TITLE = "Send the draft as an order";

/**
 * How long after a send begins its save may still commit. The send's mark lasts SEND_TIMEOUT_MS
 * (60 s), but the database's own limits (10 s to connect, 8 s for each of the save's nine
 * statements) add up to more, so a slow save could otherwise commit after the mark ran out and a
 * second send began. A save still running at 40 s is rolled back before COMMIT, which leaves 20 s
 * for the COMMIT itself (8 s at most) and for finishSend.
 */
export const COMMIT_WITHIN_MS = 40_000;

/** Why a draft can't be sent, in words, by the object's reason (contracts/mcp-tools.md). */
const NOT_SENT: Record<Extract<BeginResult, { ok: false }>["reason"], string> = {
  empty: "The draft is empty: it has no customer and no lines yet. Add them with add_to_draft, then send it.",
  no_customer: "The draft has no customer yet. Set one with add_to_draft, then send it.",
  no_lines: "The draft has no lines yet. Add them with add_to_draft, then send it.",
  busy: "The draft is being sent right now. Wait a moment, then check list_orders.",
  interrupted:
    "An earlier send of this draft didn't finish, so it may or may not have been recorded. " +
    "Check list_orders: if the order is there, clear the draft; if not, send it again.",
};

/** What sendDraft needs from the person's object: the two steps of a send (contracts/user-state.md). */
export interface SendSteps {
  beginSend(): Promise<BeginResult>;
  finishSend(token: string): Promise<{ cleared: boolean }>;
  abortSend(token: string): Promise<{ released: boolean; expired: boolean }>;
}

/** Saves a draft as an order, rolled back if it would commit after `commitBy` (ms since the epoch). */
export type SaveDraft = (draft: { customer_id: number; lines: DraftLine[] }, commitBy: number) => Promise<SavedOrder>;

/**
 * One send (research R10): the object marks the draft as being sent, `save` records the order, then
 * the object clears the draft (finishSend) or only the mark (abortSend). Exported, so the tests can
 * give it a save that fails in each way.
 */
export async function sendDraft(state: SendSteps, save: SaveDraft, scope: LogScope): Promise<ToolResult> {
  const commitBy = Date.now() + COMMIT_WITHIN_MS;
  let begun: BeginResult;
  try {
    begun = await state.beginSend();
  } catch (error) {
    return draftUnreachableResult(NAME, scope, error, "Your draft couldn't be reached just now, so nothing was sent. Try again in a few seconds.");
  }
  if (!begun.ok) return errorResult(NOT_SENT[begun.reason]);

  let order: SavedOrder;
  try {
    order = await save({ customer_id: begun.draft.customer_id, lines: begun.draft.lines }, commitBy);
  } catch (error) {
    // Not saved, or maybe saved: either way the draft stays. The mark goes, so the person can act on
    // the answer at once; if the object can't be reached, the mark runs out by itself. A draft whose
    // 24 hours ran out during the send goes with the mark, and the answer says so.
    let expired = false;
    try {
      ({ expired } = await state.abortSend(begun.token));
    } catch (abortError) {
      logStateUnreachable(NAME, scope, abortError);
    }
    const notSaved = error instanceof NotFoundError || error instanceof DatabaseUnavailableError || error instanceof TenantSetupError;
    let sentence = notSaved ? "The draft is kept." : "The draft is kept: check list_orders before sending it again.";
    if (expired) sentence = "The draft was last changed more than 24 hours ago, so it has now been cleared.";
    return withSentence(failedOrderResult(error, scope, NAME), sentence);
  }

  // The order is saved, so the answer is a success whether or not the draft can be cleared now.
  let cleared = false;
  try {
    ({ cleared } = await state.finishSend(begun.token));
  } catch (error) {
    logStateUnreachable(NAME, scope, error);
  }
  const result = savedOrderResult(order);
  if (cleared) return result;
  const note = "The draft couldn't be cleared: clear it with clear_draft in a minute, so it isn't sent again.";
  return { ...result, content: [{ type: "text" as const, text: `${result.content[0].text} ${note}` }] };
}

/** Registers `submit_draft`, for every member of the caller's company. */
export function registerSubmitDraft(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Records this person's draft order as a new order, exactly as create_order would: catalog prices, the " +
        "company's next order number, and the date today (UTC) unless you give an earlier `order_date`. The draft " +
        "is cleared only after the order is saved. Show the person the draft (view_draft) and confirm before " +
        "sending. Don't send again to retry unless an error said nothing was saved. " +
        IN_COMPANY_CURRENCY,
      // Only the order's date: the customer and the lines are the draft's. Strict, as create_order's.
      inputSchema: z.strictObject({ order_date: CreateOrderInput.shape.order_date }),
      outputSchema: CreatedOrderOutput,
      // As create_order: each success records a new order, so it isn't idempotent. The draft it came
      // from becomes that order, so nothing is lost and it isn't destructive.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ order_date }) => {
      // The change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Refused before the draft is marked, as create_order refuses it before any database work.
      const today = todayUtc();
      const refusal = futureDateRefusal(order_date, today);
      if (refusal !== undefined) return errorResult(refusal);
      return sendDraft(
        userState(ctx),
        (draft, commitBy) => saveOrder(ctx, { ...draft, order_date: order_date ?? today }, commitBy),
        ctx,
      );
    },
  );
}
