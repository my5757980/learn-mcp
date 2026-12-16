// Step 20: the usage gate (specs/step-20-billing-and-distribution/plan.md, decisions 2 to 4). It runs at
// the start of every tool call, inside the wrapper that every tool is registered through
// (src/security/audit.ts), so no tool can be added without it and no tool file calls it.
//
// The order: the call's cost, the company's plan from Neon, then the credits from the company's own
// counter, all before the tool. The server decides, never the model or a screen. The plan is read on
// every call and never cached, so an upgrade or a cancellation counts from the very next one.
//
// Nothing here can be asked to act for another company: both the plan and the counter are found from the
// verified context, and a tool's arguments only ever change how much a call costs.

import { env } from "cloudflare:workers";
import { DatabaseUnavailableError } from "../sales/db";
import { type SharedDatabaseEnv, withSharedDatabase } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { errorResult } from "../tools/results";
import { creditsFor } from "./credits";
import { type LinksEnv, plansPageUrl } from "./links";
import { type Plan, type PlanId, readCompanyPlan } from "./store";
import type { CompanyUsage } from "./usage";
import { companyUsage } from "./usage-client";
import { limitReached } from "./words";

/** What one call took from its company's month, and the plan it was counted against. */
export interface Charge {
  credits: number;
  /** The month it was taken from, YYYY-MM in UTC. */
  period: string;
  /** The month's total, this call included. */
  used: number;
  plan: Plan;
}

/** What the gate needs: the shared database, the counters, and whether links are allowed. */
export interface GateEnv extends SharedDatabaseEnv, LinksEnv {
  COMPANY_USAGE: DurableObjectNamespace<CompanyUsage>;
}

/** The tool may run, with what it was charged (null for a free tool); or the answer that refuses it. */
export type Gate =
  | { open: true; charge: Charge | null }
  | { open: false; outcome: "limit_reached" | "error"; answer: ReturnType<typeof errorResult> };

/**
 * Takes the call's credits from the company's month, or refuses the call. It fails closed: if the plan or
 * the counter can't be read, the tool doesn't run, because a limit that lets everything through when it
 * is unsure is no limit. `gateEnv` is the Worker's env, or a test's with something broken.
 */
export async function takeCredits(ctx: TenantContext, tool: string, input: unknown, gateEnv: GateEnv = env): Promise<Gate> {
  const credits = creditsFor(tool, input);
  if (credits === undefined) {
    // A mistake of ours, found by test/billing/credits.test.ts. Refused, so it is never free by accident.
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "usage.no_cost", tool }));
    return { open: false, outcome: "error", answer: errorResult(`${tool} isn't available yet, because it has no cost set.`) };
  }
  if (credits === 0) return { open: true, charge: null };

  try {
    const { plan } = await withSharedDatabase(ctx, gateEnv, readCompanyPlan);
    const { allowed, period, used } = await companyUsage(ctx, gateEnv.COMPANY_USAGE).spend(credits, plan.monthlyCredits);
    if (allowed) return { open: true, charge: { credits, period, used, plan } };
    const answer = errorResult(limitReached(tool, credits, { period, used, limit: plan.monthlyCredits }, plan.name, plansPageUrl(gateEnv)));
    return { open: false, outcome: "limit_reached", answer };
  } catch (error) {
    // The reference that the database's own log line has, or a new one when it was the counter.
    const ref = error instanceof DatabaseUnavailableError ? error.reference : crypto.randomUUID();
    logUnreachable(ctx, tool, "usage.unreachable", error, ref);
    const text =
      `Your company's monthly usage couldn't be checked just now, so ${tool} didn't run. Nothing was changed. ` +
      `Try again in a few seconds. (ref ${ref})`;
    return { open: false, outcome: "error", answer: errorResult(text) };
  }
}

/**
 * Gives a call's credits back, because it didn't do its work: it failed, it was refused, or it only asked
 * the person a question. Returns what the call cost in the end. If the counter can't be reached the
 * credits stay taken, and the audit row says so.
 */
export async function giveBack(ctx: TenantContext, tool: string, charge: Charge, gateEnv: Pick<GateEnv, "COMPANY_USAGE"> = env): Promise<number> {
  try {
    await companyUsage(ctx, gateEnv.COMPANY_USAGE).giveBack(charge.credits, charge.period);
    return 0;
  } catch (error) {
    logUnreachable(ctx, tool, "usage.not_given_back", error);
    return charge.credits;
  }
}

/** One line, with the error's kind and never its message. `ref` is the reference the person was given. */
function logUnreachable(ctx: TenantContext, tool: string, event: string, error: unknown, ref?: string): void {
  console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event, ref, tool, error: error instanceof Error ? error.name : typeof error }));
}

/**
 * Each running call's charge, kept beside the `extra` object the SDK makes for that one call. A few tools
 * need it: a costly one states its price before it goes on, and work that runs later remembers the plan
 * it began on. The key is the call's own object, so no other call can read it, and it goes when the call
 * does: nothing stays in memory between requests.
 */
const charges = new WeakMap<object, Charge>();

/** Leaves the charge for the tool. Only the wrapper calls it. */
export function keepCharge(extra: object, charge: Charge): void {
  charges.set(extra, charge);
}

/** What this call was charged, or undefined for a free one. */
export function chargeOf(extra: object): Charge | undefined {
  return charges.get(extra);
}

/** The plan this call was counted against. Work it starts keeps it (src/billing/run-time-plan.ts). */
export function planOfCall(extra: object): PlanId {
  return chargeOf(extra)?.plan.id ?? "free";
}
