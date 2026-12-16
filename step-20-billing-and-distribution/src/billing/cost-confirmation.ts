// Step 20: asking before an action that uses a large share of the month (spec.md FR-016; plan.md,
// decision 9). The question is step 16's own confirmation (src/security/confirm.ts), with the cost in
// its words: a form for a client that shows forms, the two-call fallback for the others, and the same
// sealed requestState, bound to the company, the person, the tool, its arguments and 5 minutes.
//
// The credits are already taken when the question is asked, and they are given back with the answer that
// asks it (src/security/audit.ts), so a question nobody answers costs nothing. The call that comes back
// with the person's answer is counted again from the start: if a colleague used the credits meanwhile,
// it is refused at the limit like any other call.

import type { ServerContext } from "@modelcontextprotocol/server";
import { type Confirmation, bringsAnswer, confirm } from "../security/confirm";
import type { TenantContext } from "../tenant";
import { type Charge, chargeOf } from "./gate";
import { costText } from "./words";

/** From this share of the month's credits, in percent, a call asks the person first. */
export const LARGE_SHARE_PERCENT = 20;

/** Whether a call used a large share of its company's month. */
export function isLargeShare(charge: Charge): boolean {
  return charge.credits * 100 >= charge.plan.monthlyCredits * LARGE_SHARE_PERCENT;
}

/** The sentence that states a call's cost, or undefined for a free call. */
export function chargeText(extra: object): string | undefined {
  const charge = chargeOf(extra);
  return charge && costText(charge.credits, { period: charge.period, used: charge.used, limit: charge.plan.monthlyCredits });
}

/** The tool may go on, with whether the person was asked; or the answer to return instead. */
export type CostApproval = { confirmed: true; asked: boolean } | Extract<Confirmation, { confirmed: false }>;

/** What a costly tool asks for. */
export interface CostRequest {
  /** The tool's name, and its parsed arguments without `confirmation`, which the answer is bound to. */
  tool: string;
  args: Record<string, unknown>;
  confirmation: string | undefined;
  /** The word the person types, in capitals. */
  word: string;
  /** What the call will do, in one sentence. The cost is added to it. */
  summary: string;
}

/**
 * Asks the person, with the cost, when the call uses a large share of the month; otherwise lets it go on.
 * An answer that comes with the call is always read, even when the share is small by then because the
 * company moved to a bigger plan after the question: somebody who said no gets no report.
 */
export async function confirmCost(extra: ServerContext, ctx: TenantContext, request: CostRequest): Promise<CostApproval> {
  const charge = chargeOf(extra);
  if (charge === undefined || (!isLargeShare(charge) && !bringsAnswer(extra, request.confirmation))) return { confirmed: true, asked: false };
  const { summary, ...rest } = request;
  const answer = await confirm(extra, ctx, { ...rest, summary: `${summary} ${chargeText(extra)}` });
  return answer.confirmed ? { confirmed: true, asked: true } : answer;
}
