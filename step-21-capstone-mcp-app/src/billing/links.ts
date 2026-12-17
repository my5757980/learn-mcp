// Step 20: whether this deployment may talk about plans at all (DISTRIBUTION.md, "The ChatGPT listing").
//
// OpenAI's rules for a listed plugin (section 5.1) don't allow one to show subscription plans, promote an
// upgrade or link to a page that starts one. So UPGRADE_LINKS, set per deployment in environments.ts,
// switches all of that off together: the links, the plans' names and prices, and the upgrade_plan tool.
// The limits stay: they are counted and enforced the same way either way.

/** What this file reads from the Worker's env. */
export interface LinksEnv {
  UPGRADE_LINKS: string;
  BETTER_AUTH_URL: string;
}

/** The page where a signed-in person sees the plans, and an admin starts paying. */
export const PLANS_PATH = "/plans";

/** The plans page's address. The page itself is always served: the setting is about what the chat shows. */
export function plansAddress(env: Pick<LinksEnv, "BETTER_AUTH_URL">): string {
  return new URL(PLANS_PATH, env.BETTER_AUTH_URL).toString();
}

/**
 * The same address for the chat, or null where this deployment may not link to it. Only "on" switches
 * links on, so a missing or misspelt setting shows none. The address is the server's own: the page signs
 * the person in itself, and no payment page is ever linked directly (plan.md, decision 5).
 */
export function plansPageUrl(env: LinksEnv): string | null {
  return env.UPGRADE_LINKS === "on" ? plansAddress(env) : null;
}
