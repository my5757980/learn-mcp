import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NOT_AN_ADMIN, NOT_A_MEMBER } from "../../src/imports/store";
import type { ImportRow } from "../../src/imports/message";
import { type RecordedRow, deliver, importState, orderCount, orderRow, recordedRows, saveTestImport } from "../helpers/imports";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { removeMembership, seedPerson, setRole } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Authority at run time (AGENTS.md; specs/step-12-queues/research.md R7, User Story 6), in both tiers.
// Each batch reads its starter's role from D1 right before it writes. A removal or a demotion between
// two batches stops the import for good: giving the rights back doesn't restart it.

/** 120 valid rows for fixture A: three batches of 50, 50 and 20. */
const ROWS: ImportRow[] = Array.from({ length: 120 }, (_, i) => orderRow(i + 2, "2026-07-01", String((i % 3) + 1), `P-${(i % 3) + 1}`, "1"));

/**
 * Waits until some session is waiting for a lock, within the connector role's 5-second statement
 * timeout. pg_locks shows every role's locks; pg_stat_activity hides another role's wait.
 */
async function waitForLockWait(watcher: pg.Client): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const { rows } = await watcher.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted");
    if ((rows[0] as { n: number }).n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The batch never waited for the import's lock.");
}

/** The rows of one batch, all failed with the stop's reason. */
function stoppedRows(batch: { rows: ImportRow[] }, reason: string): RecordedRow[] {
  return batch.rows.map((row) => ({ row_number: row.row, outcome: "failed", order_id: null, reason_code: "stopped", reason }));
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("an import whose starter loses their rights, in $tier (User Story 6)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it.each([
    {
      change: "removed from the company",
      reason: NOT_A_MEMBER,
      take: (userId: string, orgId: string) => removeMembership(userId, orgId),
    },
    {
      change: "demoted to member",
      reason: NOT_AN_ADMIN,
      take: (userId: string, orgId: string) => setRole(userId, orgId, "member"),
    },
  ])("stops for good when the starter is $change between two batches", async ({ reason, take }) => {
    const starter = (await personIn(company.orgId, "admin")).identity.userId;
    const { importId, batches } = await saveTestImport(company.orgId, starter, ROWS);
    const orders = await orderCount(owner, company.orgId);

    // Batch 1, while the starter is an admin: 50 orders.
    await deliver([batches[0]]);
    expect(await orderCount(owner, company.orgId)).toBe(orders + 50);

    // The right is taken away: batch 2 writes no order, stops the import and fails its rows.
    await take(starter, company.orgId);
    const second = await deliver([batches[1]]);
    expect(second.result.explicitAcks).toEqual(second.ids);
    expect(await orderCount(owner, company.orgId)).toBe(orders + 50);
    expect(await importState(owner, company.orgId, importId)).toEqual({ status: "stopped", stop_reason: reason, finished_at: null });
    expect((await recordedRows(owner, company.orgId, importId)).slice(50)).toEqual(stoppedRows(batches[1], reason));

    // The right given back doesn't restart it: batch 3 still writes nothing and fails its rows.
    await seedPerson({ userId: starter, orgId: company.orgId, role: "admin" });
    await deliver([batches[2]]);
    expect(await orderCount(owner, company.orgId)).toBe(orders + 50);
    const recorded = await recordedRows(owner, company.orgId, importId);
    expect(recorded.slice(100)).toEqual(stoppedRows(batches[2], reason));
    expect(recorded.slice(0, 50).every((row) => row.outcome === "done")).toBe(true);
    // Every row is recorded now, so the stopped import gets its end time and keeps its state.
    const state = await importState(owner, company.orgId, importId);
    expect(state).toMatchObject({ status: "stopped", stop_reason: reason });
    expect(state?.finished_at).toBeInstanceOf(Date);
  });

  it("reads the role once it holds the import's lock: a demotion while the batch waits for the lock stops it", async () => {
    // Codex review, 2026-12-09: the role was read before the transaction, so a demotion while the
    // batch waited for the database or the import's lock went unseen.
    const starter = (await personIn(company.orgId, "admin")).identity.userId;
    const { importId, batches } = await saveTestImport(company.orgId, starter, ROWS.slice(0, 3));
    const orders = await orderCount(owner, company.orgId);
    const watcher = await connect();
    try {
      // Another transaction holds the import's row, so the batch has to wait for its lock.
      await owner.query("BEGIN");
      await owner.query("SELECT 1 FROM public.imports WHERE org_id = $1 AND import_id = $2 FOR UPDATE", [company.orgId, importId]);
      const delivery = deliver(batches);
      await waitForLockWait(watcher);
      // The starter is demoted while the batch waits, then the lock is let go.
      await setRole(starter, company.orgId, "member");
      await owner.query("COMMIT");
      await delivery;
    } finally {
      await owner.query("ROLLBACK").catch(() => undefined);
      await watcher.end();
    }

    expect(await orderCount(owner, company.orgId)).toBe(orders);
    expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "stopped", stop_reason: NOT_AN_ADMIN });
  });

  it("reads the current rights: a starter removed and added back before any batch ran still imports", async () => {
    const starter = (await personIn(company.orgId, "admin")).identity.userId;
    const { importId, batches } = await saveTestImport(company.orgId, starter, ROWS.slice(0, 3));
    await removeMembership(starter, company.orgId);
    await seedPerson({ userId: starter, orgId: company.orgId, role: "admin" });

    await deliver(batches);
    expect((await recordedRows(owner, company.orgId, importId)).map((row) => row.outcome)).toEqual(["done", "done", "done"]);
    expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "finished" });
  });
});
