import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildBatches } from "../../src/imports/message";
import { GAVE_UP } from "../../src/imports/rows";
import { queueNames } from "../../src/shared/resource-names";
import { markImportFailed } from "../../src/imports/store";
import { withTenant } from "../../src/tenancy/router";
import { tenantKey } from "../../src/tenant";
import {
  deliver,
  failedRow,
  importState,
  lastOrder,
  orderRow,
  recordedRows,
  saveTestImport,
  withDatabaseDown,
} from "../helpers/imports";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "../helpers/pg";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// The dead-letter consumer (User Story 5; research R11, FR-017; contracts/order-import-queue.md), in
// both tiers. A batch reaches the dead-letter queue after four failed tries; here the test delivers
// it there itself. Its rows not recorded yet are marked failed, so the import can finish.

/** `count` valid rows for a copy of fixture A, from row 2. */
const validRows = (count: number) =>
  Array.from({ length: count }, (_, i) => orderRow(i + 2, "2026-08-20", String((i % 3) + 1), `P-${(i % 3) + 1}`, "1"));

const TO_DEAD_LETTERS = { queue: queueNames(env.WORKER_NAME).orderImportsDlq };

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient(), binding: "HYPERDRIVE" as const },
  {
    tier: "a dedicated company",
    make: () => newDedicatedCompany(),
    connect: () => saffronOwnerClient(),
    binding: "HYPERDRIVE_SAFFRON" as const,
  },
])("the dead-letter consumer in $tier", ({ make, connect, binding }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let admin: string;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    admin = (await personIn(company.orgId, "admin")).identity.userId;
  });

  afterAll(async () => {
    await owner.end();
  });

  it("marks the rows not recorded yet as failed with the contract's reason, leaves the recorded ones, and finishes the import", async () => {
    const before = await lastOrder(owner, company.orgId);
    const { importId, batches } = await saveTestImport(company.orgId, admin, validRows(5));
    // Rows 2 and 3 were already written, by a delivery that held only them.
    await deliver([{ ...batches[0], rows: batches[0].rows.slice(0, 2) }]);
    const written = await recordedRows(owner, company.orgId, importId);
    expect(written.map((row) => row.outcome)).toEqual(["done", "done"]);

    const { ids, result } = await deliver(batches, 1, TO_DEAD_LETTERS);
    expect(result.explicitAcks).toEqual(ids);
    expect(GAVE_UP).toBe("couldn't be imported after 4 tries: the database didn't answer. Import this row again.");
    expect(await recordedRows(owner, company.orgId, importId)).toEqual([
      ...written,
      failedRow(4, "gave_up", GAVE_UP),
      failedRow(5, "gave_up", GAVE_UP),
      failedRow(6, "gave_up", GAVE_UP),
    ]);
    // No order is written by the dead-letter consumer.
    expect(await lastOrder(owner, company.orgId)).toBe(before + 2);
    const state = await importState(owner, company.orgId, importId);
    expect(state).toMatchObject({ status: "finished", stop_reason: null });
    expect(state?.finished_at).toBeInstanceOf(Date);
  });

  it("leaves the import running while another batch is still waiting, and that batch finishes it", async () => {
    const { importId, batches } = await saveTestImport(company.orgId, admin, validRows(60));

    await deliver([batches[0]], 1, TO_DEAD_LETTERS);
    expect((await recordedRows(owner, company.orgId, importId)).map((row) => row.reason_code)).toEqual(Array(50).fill("gave_up"));
    expect(await importState(owner, company.orgId, importId)).toEqual({ status: "running", stop_reason: null, finished_at: null });

    await deliver([batches[1]]);
    const recorded = await recordedRows(owner, company.orgId, importId);
    expect(recorded.filter((row) => row.outcome === "done")).toHaveLength(10);
    expect(recorded).toHaveLength(60);
    expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "finished" });
  });

  it("acknowledges a message that fails the schema, one for an unknown company and one for an unknown import, writing nothing", async () => {
    const before = await lastOrder(owner, company.orgId);
    // A company whose tier, as cached, names a database this Worker has no binding for.
    const nowhere = uniqueOrgId("nowhere");
    await env.CACHE.put(tenantKey({ orgId: nowhere }, "tier"), JSON.stringify({ tier: "dedicated", binding: "HYPERDRIVE_UNKNOWN" }));
    const [unknownCompany] = buildBatches({ orgId: nowhere, userId: admin, requestId: "test-request" }, crypto.randomUUID(), validRows(1));
    const missing = crypto.randomUUID();
    const [unknownImport] = buildBatches({ orgId: company.orgId, userId: admin, requestId: "test-request" }, missing, validRows(1));

    const lines: Record<string, unknown>[] = [];
    const errors = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      try {
        lines.push(JSON.parse(String(line)));
      } catch {
        lines.push({ raw: String(line) });
      }
    });
    try {
      const { ids, result } = await deliver([{ v: 2 }, unknownCompany, unknownImport], 1, TO_DEAD_LETTERS);
      expect(result.explicitAcks).toEqual(ids);
      expect(result.retryMessages).toEqual([]);
    } finally {
      errors.mockRestore();
    }
    // Each was refused for its own reason, all under the contract's one event. The router also logs
    // the database it has no binding for, with the same reference.
    const refused = lines.filter((line) => line.event === "import.dead.invalid");
    expect(refused).toHaveLength(3);
    expect(refused[0]).toMatchObject({ org: null, issue: "v: invalid_value" });
    expect(refused[1]).toMatchObject({ org: nowhere, why: "unknown_company" });
    expect(refused[2]).toMatchObject({ org: company.orgId, import: missing, why: "not_found" });
    expect(lines.find((line) => line.event === "tenant_setup_error")).toMatchObject({
      org: nowhere,
      binding: "HYPERDRIVE_UNKNOWN",
      ref: refused[1].ref,
    });
    expect(lines).toHaveLength(4);
    expect(await lastOrder(owner, company.orgId)).toBe(before);
    expect(await recordedRows(owner, company.orgId, missing)).toEqual([]);
  });

  it("acknowledges a batch of a failed import, and writes nothing for it (FR-009)", async () => {
    const { importId, batches, scope } = await saveTestImport(company.orgId, admin, validRows(2));
    await withTenant(scope, env, "write", (db) => markImportFailed(db, importId));

    const { ids, result } = await deliver(batches, 1, TO_DEAD_LETTERS);
    expect(result.explicitAcks).toEqual(ids);
    expect(await recordedRows(owner, company.orgId, importId)).toEqual([]);
    expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "failed" });
  });

  it("retries while the database is down, after 30 seconds, and writes nothing", async () => {
    const { importId, batches } = await saveTestImport(company.orgId, admin, validRows(2));

    const { ids, result, retries } = await deliver(batches, 1, { ...TO_DEAD_LETTERS, env: withDatabaseDown(binding) });
    expect(result.retryMessages).toEqual([{ msgId: ids[0] }]);
    expect(result.explicitAcks).toEqual([]);
    expect(retries[0]).toHaveBeenCalledWith({ delaySeconds: 30 });
    expect(await recordedRows(owner, company.orgId, importId)).toEqual([]);
    expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "queued" });
  });
});
