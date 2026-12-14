// Step 10: the fixture companies' playbooks (specs/step-10-skills-over-mcp/data-model.md).
//
// test/global-setup.ts loads one for fixture-a (variant A), and for fixture-b and saffron-retail
// (variant B), after their sales rows. Every part differs between the two variants, so a playbook
// that crossed from one company to another would show. The data matrix also needs them: an entry
// can only belong to a company that has a playbook row. Companies made by a test get no playbook.
// This file imports types only, so it runs in Node (the global setup) and in workerd (the tests).
import type { FixtureClient, Variant } from "./sales.ts";

/** One fixture playbook, as the tables hold it. */
export interface FixturePlaybook {
  revenueTarget: string;
  orderTarget: number;
  productTerms: string[];
  signOffSteps: string[];
}

export const FIXTURE_PLAYBOOKS: Record<Variant, FixturePlaybook> = {
  A: {
    revenueTarget: "15000.00",
    orderTarget: 6,
    productTerms: ["Tea crates ship on Mondays", "Net 15 for repeat buyers"],
    signOffSteps: ["The owner approves every refund"],
  },
  B: {
    revenueTarget: "9000.00",
    orderTarget: 3,
    productTerms: ["Spice orders need a lab certificate"],
    signOffSteps: ["The quality lead signs every export order", "Finance checks any order over 4,000"],
  },
};

/** What only each variant's playbook says, for the tests that look for a crossing. */
export const PLAYBOOK_ONLY: Record<Variant, string[]> = {
  A: ["15000.00", ...FIXTURE_PLAYBOOKS.A.productTerms, ...FIXTURE_PLAYBOOKS.A.signOffSteps],
  B: ["9000.00", ...FIXTURE_PLAYBOOKS.B.productTerms, ...FIXTURE_PLAYBOOKS.B.signOffSteps],
};

/** Inserts one fixture company's playbook: the row, then its entries in position order. */
export async function loadFixturePlaybook(client: FixtureClient, orgId: string, variant: Variant): Promise<void> {
  const playbook = FIXTURE_PLAYBOOKS[variant];
  await client.query(
    "INSERT INTO public.company_playbooks (org_id, monthly_revenue_target, monthly_order_target, updated_by) VALUES ($1, $2, $3, 'fixture_admin')",
    [orgId, playbook.revenueTarget, playbook.orderTarget],
  );
  const entries: [kind: string, items: string[]][] = [
    ["product_term", playbook.productTerms],
    ["sign_off_step", playbook.signOffSteps],
  ];
  for (const [kind, items] of entries) {
    for (const [index, text] of items.entries()) {
      await client.query("INSERT INTO public.company_playbook_entries (org_id, kind, position, text) VALUES ($1, $2, $3, $4)", [
        orgId,
        kind,
        index + 1,
        text,
      ]);
    }
  }
}
