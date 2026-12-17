import { DurableObject } from "cloudflare:workers";
import { currentMonth } from "../reports/period";

// Step 20: one company's usage this month (specs/step-20-billing-and-distribution/plan.md, decision 4).
//
// Each object belongs to one company, named org:<orgId>, and only src/billing/usage-client.ts turns a
// verified context into one, so no tool input can reach another company's count. Every request of the
// company, from every person and every location, reaches this one object.
//
// Why a Durable Object and not a row in Neon or a KV value: twenty calls can arrive at the same moment.
// Read, add and save, done twenty times at once, would let them all see the same old number. This object
// runs one call at a time, and `spend` never awaits anything between reading and saving, so the checks
// happen one after another and no two calls can take the same last credit.
//
// It holds one value: the month and the credits used in it. A new month starts from 0 by itself, the
// first time anyone uses something in it, so there is no reset job that could fail. The plan isn't kept
// here: it is in Neon, and its limit comes with every call, so an upgrade counts from the next call.

/** The storage key of the one value. */
const USED = "used";

/** What is stored, and what `read` gives: the month (YYYY-MM, UTC) and the credits used in it. */
export interface Usage {
  period: string;
  used: number;
}

/** What `spend` did. `used` is the month's total after it; a refusal takes nothing. */
export interface Spent extends Usage {
  allowed: boolean;
}

export class CompanyUsage extends DurableObject<Env> {
  /** This month's count. An older month's count is over, so it reads as 0. */
  private current(now: Date): Usage {
    const period = currentMonth(now);
    const stored = this.ctx.storage.kv.get<Usage>(USED);
    return stored?.period === period ? stored : { period, used: 0 };
  }

  /**
   * Takes `credits` from the month if the company's `limit` leaves room for all of them, and nothing
   * otherwise. There is no partial spend: a call either has what it needs or doesn't run.
   */
  spend(credits: number, limit: number): Spent {
    checkCredits(credits);
    const usage = this.current(new Date());
    if (usage.used + credits > limit) return { ...usage, allowed: false };
    const after = { period: usage.period, used: usage.used + credits };
    this.ctx.storage.kv.put(USED, after);
    return { ...after, allowed: true };
  }

  /**
   * Gives back what a call took and didn't use, because it failed or only asked a question. Credits from
   * a month that is over are gone with it, and the count never goes below 0.
   */
  giveBack(credits: number, period: string): void {
    checkCredits(credits);
    const usage = this.current(new Date());
    if (usage.period !== period || usage.used === 0) return;
    this.ctx.storage.kv.put(USED, { period, used: Math.max(0, usage.used - credits) } satisfies Usage);
  }

  /** The month and the credits used in it. Reading changes nothing. */
  read(): Usage {
    return this.current(new Date());
  }
}

/** A cost is a whole number from 0. Anything else is a bug, and must not be able to lower the count. */
function checkCredits(credits: number): void {
  if (!Number.isInteger(credits) || credits < 0) throw new RangeError("Credits must be a whole number, 0 or more.");
}
