import { setCompany } from "../../db/tenant.ts";
import type { PlanId } from "../../src/billing/store";
import type { Role } from "../../src/tenant";
import { loadFixturePlan } from "../fixtures/plans";
import { type Variant, loadFixtureCompany } from "../fixtures/sales";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "./pg";
import { seedPerson, type TestPerson } from "./seed";

// The two companies the tenancy tests act as (test/global-setup.ts loads both):
// - fixture-a is a shared-tier company: its rows are in stockroom_test, beside everyone else's.
// - saffron-retail is the dedicated-tier company: its rows are only in stockroom_test_saffron, and
//   its tenants row (in stockroom_test) names HYPERDRIVE_SAFFRON.
// Other tests hold both companies' answers, so no test ever writes to them.

/** The shared-tier company of the tenancy tests. */
export const SHARED_ORG = "fixture-a";
/** The dedicated-tier company of the tenancy tests. */
export const DEDICATED_ORG = "saffron-retail";

/** The company names the tenancy tests give in D1, as a real sign-up would. */
export const COMPANY_NAMES: Record<string, string> = {
  [SHARED_ORG]: "Al-Noor Traders",
  [DEDICATED_ORG]: "Saffron Retail Group",
};

/**
 * A new person who is a member of `orgId` with `role`, with a token for that company. The company's
 * D1 row is made if it doesn't exist yet. D1 is fresh for every test file, so each file seeds the
 * people it needs.
 */
export async function personIn(orgId: string, role: Role = "member"): Promise<TestPerson> {
  return seedPerson({
    userId: uniqueOrgId("person"),
    orgId,
    role,
    orgName: COMPANY_NAMES[orgId] ?? `Company ${orgId}`,
  });
}

/** A token for a new person who is a member of `orgId` with `role`. */
export async function tokenFor(orgId: string, role: Role = "member"): Promise<string> {
  return (await personIn(orgId, role)).token;
}

/** A company made for one test: its ID, and a token for one of its admins. */
export interface NewCompany {
  orgId: string;
  token: string;
}

/**
 * Adds a dedicated tier record for `orgId` in the shared test database, as its owner, with the
 * company set, as the dedicated setup script does on Neon, and the biggest plan, which lives there too.
 */
async function addTierRecord(orgId: string, binding: string): Promise<void> {
  const owner = await ownerClient();
  try {
    await owner.query("BEGIN");
    await setCompany(owner, orgId);
    await owner.query("INSERT INTO public.tenants (org_id, tier, database_binding) VALUES ($1, 'dedicated', $2)", [
      orgId,
      binding,
    ]);
    await loadFixturePlan(owner, orgId);
    await owner.query("COMMIT");
  } catch (error) {
    await owner.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await owner.end();
  }
}

/**
 * A new dedicated company: its tier record names `binding` (HYPERDRIVE_SAFFRON unless a test wants
 * one the router doesn't know), and for HYPERDRIVE_SAFFRON its rows are fixture A's (or `variant`'s),
 * in stockroom_test_saffron only. Writes go to it, never to saffron-retail.
 */
export async function newDedicatedCompany(binding = "HYPERDRIVE_SAFFRON", variant: Variant = "A"): Promise<NewCompany> {
  const orgId = uniqueOrgId("dedicated");
  await addTierRecord(orgId, binding);
  if (binding === "HYPERDRIVE_SAFFRON") {
    const saffron = await saffronOwnerClient();
    try {
      await loadFixtureCompany(saffron, orgId, variant);
    } finally {
      await saffron.end();
    }
  }
  return { orgId, token: (await personIn(orgId, "admin")).token };
}

/**
 * A new shared company: fixture A's rows (or `variant`'s) in stockroom_test, and no tier record. It is on
 * the biggest plan (test/fixtures/plans.ts), unless a billing test asks for another: "free" is a company
 * that never paid, with no plan row at all.
 */
export async function newSharedCompany(variant: Variant = "A", plan: PlanId = "team"): Promise<NewCompany> {
  const orgId = uniqueOrgId("shared");
  const owner = await ownerClient();
  try {
    await loadFixtureCompany(owner, orgId, variant);
    if (plan !== "free") await loadFixturePlan(owner, orgId, plan);
  } finally {
    await owner.end();
  }
  return { orgId, token: (await personIn(orgId, "admin")).token };
}
