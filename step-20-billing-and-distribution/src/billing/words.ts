// Step 20: the words about credits and limits, in one place, so a tool's refusal, a confirmation, the
// plan's summary and the plans page all say the same thing. Pure: no clock, no database.

import { monthName } from "../reports/period";
import { creditsText } from "./credits";
import { dayName, resetsOn } from "./month";
import type { CompanyPlan, Plan } from "./store";

/** A company's month: what it may use and what it has used. */
export interface Allowance {
  /** YYYY-MM, in UTC. */
  period: string;
  used: number;
  limit: number;
}

/** What is left. A company that moved to a smaller plan may have used more than its new limit: that is 0, not less. */
export function creditsLeft({ used, limit }: Pick<Allowance, "used" | "limit">): number {
  return Math.max(0, limit - used);
}

/** A share of the month, in whole percent: "24%". A use too small to round to 1 says so. */
export function shareText(credits: number, limit: number): string {
  const percent = Math.round((credits * 100) / limit);
  return percent === 0 && credits > 0 ? "less than 1%" : `${percent}%`;
}

/** "The credits start again on 1 January 2027 (UTC)." */
export function startsAgain(period: string): string {
  return `The credits start again on ${dayName(resetsOn(period))} (UTC).`;
}

/** "52 of 100 credits used in December 2026 (52%), 48 left." */
export function usageText(allowance: Allowance): string {
  return (
    `${allowance.used.toLocaleString("en-US")} of ${creditsText(allowance.limit)} used in ${monthName(allowance.period)} ` +
    `(${shareText(allowance.used, allowance.limit)}), ${creditsLeft(allowance).toLocaleString("en-US")} left.`
  );
}

/** "Free", or "$29 a month". */
export function priceText({ monthlyPriceCents }: Pick<Plan, "monthlyPriceCents">): string {
  if (monthlyPriceCents === 0) return "Free";
  const dollars = monthlyPriceCents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)} a month`;
}

/** What a person should know about the subscription, or null when there is nothing to say. */
export function statusText({ plan, status, endsAt }: Pick<CompanyPlan, "plan" | "status" | "endsAt">): string | null {
  switch (status) {
    case "none":
      return null;
    case "active":
      return endsAt === null ? null : `It was cancelled and ends on ${dayName(endsAt.toISOString().slice(0, 10))}. After that the company is on the Free plan.`;
    case "past_due":
      return `The last payment failed. The company keeps the ${plan.name} plan while Stripe tries the card again. An admin can change the card.`;
    case "unpaid":
      return "The payments failed, so the company is on the Free plan until an admin changes the card.";
    case "ended":
      return "The company's paid plan has ended.";
  }
}

/**
 * The answer at the limit: what happened, what the call needed, when the month starts again and, where
 * this deployment may link to it, where to upgrade. It is the server's own words only, so it needs no
 * quoting. `plansUrl` is null where no link is allowed, and then the plan isn't named either.
 */
export function limitReached(tool: string, needed: number, allowance: Allowance, planName: string, plansUrl: string | null): string {
  const left = creditsLeft(allowance);
  const of = `its ${creditsText(allowance.limit)} for ${monthName(allowance.period)}`;
  return [
    `Monthly limit reached: ${tool} needs ${creditsText(needed)}, and your company has ${left} left of ${of}` +
      `${plansUrl === null ? "" : ` on the ${planName} plan`}. Nothing was done.`,
    ...(left === 0 ? [] : ["A smaller request may still fit."]),
    startsAgain(allowance.period),
    ...(plansUrl === null ? [] : [`To go on now, an admin of the company can upgrade, outside this chat: ${plansUrl}`]),
  ].join(" ");
}

/** What a call costs, for the question before it: "It uses 24 of your company's 100 credits for December 2026 (24%) and leaves 52." */
export function costText(credits: number, after: Allowance): string {
  return (
    `It uses ${credits.toLocaleString("en-US")} of your company's ${creditsText(after.limit)} for ${monthName(after.period)} ` +
    `(${shareText(credits, after.limit)}) and leaves ${creditsLeft(after).toLocaleString("en-US")}.`
  );
}
