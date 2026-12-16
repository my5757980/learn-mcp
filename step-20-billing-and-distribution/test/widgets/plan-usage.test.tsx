import { readFileSync, readdirSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanUsage } from "../../widgets/plan-usage/PlanUsage.tsx";
import { type MyPlanView, barOf, biggerPlansText, factsOf, limitText, titleOf } from "../../widgets/plan-usage/view.ts";

// Step 20: the plan and usage screen (specs/step-20-billing-and-distribution/spec.md, FR-013), rendered
// to static HTML in Node. It shows what get_my_plan answered, and it has no checkout: no price to pay, no
// card and no form, only a button that opens the plans page in the browser.

const FREE = { id: "free", name: "Free", monthly_price_usd: 0, monthly_credits: 100 };
const PRO = { id: "pro", name: "Pro", monthly_price_usd: 29, monthly_credits: 5000 };
const TEAM = { id: "team", name: "Team", monthly_price_usd: 99, monthly_credits: 25_000 };

const VIEW: MyPlanView = {
  period: "2026-12",
  credits: { used: 1250, limit: 5000, left: 3750 },
  resets_on: "2027-01-01",
  plan: PRO,
  note: null,
  bigger_plans: [TEAM],
  can_upgrade: true,
  plans_page: "https://stockroom.example/plans",
};

/** What the server sends with UPGRADE_LINKS off, for a directory that allows no plans in an app. */
const LINKS_OFF: MyPlanView = { ...VIEW, plan: null, bigger_plans: [], can_upgrade: false, plans_page: null };

function render(view: MyPlanView, more: { loading?: boolean; message?: string } = {}): string {
  const status = more.message === undefined ? null : { message: more.message, tone: "info" as const };
  return renderToStaticMarkup(
    <PlanUsage view={view} loading={more.loading ?? false} status={status} onOpen={() => {}} onCheck={() => {}} />,
  );
}

describe("the plan and usage screen", () => {
  it("shows the plan, its price, the month as a bar with its numbers in words, and when the credits start again", () => {
    const html = render(VIEW);
    expect(html).toContain("<h2>Pro plan</h2>");
    for (const [label, value] of [
      ["Price", "$29 a month"],
      ["Credits left", "3,750"],
      ["They start again on", "2027-01-01 (UTC)"],
    ]) {
      expect(html).toContain(`<dt>${label}</dt><dd>${value}</dd>`);
    }
    // The bar's label is also on the screen, so nobody has to judge its length or colour.
    const label = "1,250 of 5,000 credits used in 2026-12";
    expect(html).toContain(`<progress value="1250" max="5000" aria-label="${label}"></progress><p class="muted">${label}</p>`);
  });

  it("names the bigger plans, and who can choose one", () => {
    expect(biggerPlansText({ ...VIEW, plan: FREE, bigger_plans: [PRO, TEAM] })).toBe(
      "Bigger plans: Pro ($29 a month, 5,000 credits a month) and Team ($99 a month, 25,000 credits a month). " +
        "Ask in the chat to upgrade, or open the plans page.",
    );
    expect(biggerPlansText({ ...VIEW, can_upgrade: false })).toMatch(/An admin of your company can upgrade\.$/);
    expect(biggerPlansText({ ...VIEW, plan: TEAM, bigger_plans: [] })).toBeNull();
  });

  it("says in words that the credits are used up, and draws no bar past full", () => {
    const over: MyPlanView = { ...VIEW, plan: FREE, credits: { used: 130, limit: 100, left: 0 } };
    expect(limitText(over)).toBe("This month's credits are used up. Work that needs credits waits until they start again.");
    expect(barOf(over)).toEqual({ value: 100, max: 100, label: "130 of 100 credits used in 2026-12" });
    expect(render(over)).toContain("This month&#x27;s credits are used up.");
    expect(limitText(VIEW)).toBeNull();
  });

  it("shows the note on a cancelled plan or a failed payment", () => {
    const note = "It was cancelled and ends on 1 January 2027. After that the company is on the Free plan.";
    expect(render({ ...VIEW, note })).toContain(`<p>${note}</p>`);
  });

  it("has two real buttons, and the second can't be pressed again while the plan is being read", () => {
    const html = render(VIEW);
    expect([...html.matchAll(/<button type="button"[^>]*>([^<]+)<\/button>/g)].map((match) => match[1])).toEqual([
      "Open the plans page",
      "Check again",
    ]);
    expect(html).not.toContain("disabled");
    expect(render(VIEW, { loading: true })).toMatch(/<button type="button" disabled="">Check again<\/button>/);
  });

  it("announces what happened in a live region", () => {
    expect(render(VIEW, { message: "This is the plan and the usage now." })).toMatch(
      /<p[^>]*role="status"[^>]*>This is the plan and the usage now\.<\/p>/,
    );
  });

  it("has no checkout: nothing to type, no form, no link and no frame", () => {
    for (const view of [VIEW, { ...VIEW, plan: FREE, bigger_plans: [PRO, TEAM] }, LINKS_OFF]) {
      expect(render(view)).not.toMatch(/<(form|input|select|textarea|iframe|a|script)\b/);
    }
    // Nor does its code name Stripe or a card, or load anything from outside.
    const folder = new URL("../../widgets/plan-usage/", import.meta.url);
    for (const file of readdirSync(folder)) {
      const code = readFileSync(new URL(file, folder), "utf8");
      expect(code, file).not.toMatch(/stripe/i);
      expect(code, file).not.toMatch(/https?:\/\//);
    }
  });

  it("shows the usage alone when the server shows no plans: no price, no plan, no page to open", () => {
    expect(titleOf(LINKS_OFF)).toBe("Usage in 2026-12");
    expect(factsOf(LINKS_OFF).map((fact) => fact.label)).toEqual(["Credits left", "They start again on"]);
    const html = render(LINKS_OFF);
    expect(html).toContain("1,250 of 5,000 credits used in 2026-12");
    expect(html).not.toMatch(/plan|upgrade|\$/i);
    expect(html).toContain("Check again");
  });

  it("shows a stored name with markup in it as text", () => {
    const html = render({ ...VIEW, plan: { ...PRO, name: '<img src=x onerror="alert(1)">' } });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; plan");
  });
});
