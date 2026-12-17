/// <reference types="@cloudflare/vitest-plugin/types" />
import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { vi } from "vitest";
import { readList } from "../../src/imports/csv";
import type { ImportKind } from "../../src/imports/kinds";
import { type ImportPiece, piecesOf } from "../../src/imports/queue";
import { problemWith } from "../../src/imports/rows";
import { saveImport } from "../../src/imports/store";
import worker from "../../src/index";
import { queueNames } from "../../src/shared/resource-names";
import { asOwner, uniqueId } from "./pg";
import type { TestPerson } from "./seed";
import { inCompany } from "./shop";

// Imports without the waiting. A list is saved as import_from_csv saves it, and its pieces are handed to the Worker's
// own queue handler, so every delivery is one that the test chose. The pieces that the tool itself sends go to the
// test runtime's queue, which delivers them when it likes: by then a test has done the work, and they find nothing.

export interface SavedImport {
  number: number;
  pieces: ImportPiece[];
}

/** Saves a list for this person, and returns its number and the messages that would be queued for it. */
export async function saveList({ identity }: TestPerson, kind: ImportKind, csv: string, supplierNumber: number | null = null): Promise<SavedImport> {
  const { header, layout, rows } = readList(kind, csv);
  const checked = rows.map((row) => ({ ...row, problem: problemWith(kind, layout, row.given) }));
  const number = await inCompany(identity.orgId, (db) => saveImport(db, identity, { kind, header, supplierNumber, rows: checked }));
  const usable = checked.filter((row) => row.problem === undefined);
  return { number, pieces: piecesOf({ ...identity, requestId: uniqueId("req") }, number, usable) };
}

export interface DeliveryOptions {
  /** Which try it is. The first, unless given. */
  attempt?: number;
  /** To the dead-letter queue, as after the last try. */
  dead?: boolean;
  /** Bindings to replace, as when a database can't be reached. */
  env?: Partial<Env>;
}

export interface Delivery {
  /** How many messages are off the queue. */
  done: number;
  /** For each message that comes again: after how many seconds. */
  again: (number | undefined)[];
}

/** Delivers messages one after the other, as Cloudflare would: each in a batch of its own. */
export async function deliver(bodies: unknown[], options: DeliveryOptions = {}): Promise<Delivery> {
  const queues = queueNames(env.WORKER_NAME);
  const bindings = { ...env, ...options.env };
  const delivery: Delivery = { done: 0, again: [] };
  for (const body of bodies) {
    const message = { id: crypto.randomUUID(), timestamp: new Date(), attempts: options.attempt ?? 1, body };
    const batch = createMessageBatch(options.dead ? queues.importsDlq : queues.imports, [message]);
    const retry = vi.spyOn(batch.messages[0]!, "retry");
    const ctx = createExecutionContext();
    // The database module reads its binding from the env of cloudflare:workers, so that one is replaced too.
    await withEnv(bindings, () => worker.queue(batch, bindings));
    const result = await getQueueResult(batch, ctx);
    delivery.done += result.explicitAcks.length;
    for (const [asked] of retry.mock.calls) delivery.again.push(asked?.delaySeconds);
  }
  return delivery;
}

/** What became of each row, by its line: the product's code, why it failed, or "waiting". */
export async function outcomes(orgId: string, importNumber: number): Promise<Record<number, string>> {
  return asOwner(async (owner) => {
    const { rows } = await owner.query<{ line: number; outcome: string }>(
      `SELECT line, coalesce(product_code, reason, 'waiting') AS outcome FROM public.import_rows
       WHERE org_id = $1 AND import_number = $2 ORDER BY line`,
      [orgId, importNumber],
    );
    return Object.fromEntries(rows.map(({ line, outcome }) => [line, outcome]));
  });
}
