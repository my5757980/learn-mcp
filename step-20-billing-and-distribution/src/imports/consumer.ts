// The order-import consumers (specs/step-12-queues/contracts/order-import-queue.md; research R7, R10,
// R11).
//
// The same Worker that serves /mcp consumes learn-mcp-step-20-order-imports and its dead-letter
// queue. Each message is handled on its own, one at a time, and acknowledged or retried on its own,
// so one failing batch never sends the others round again. A message carries only the envelope
// (company, person, request), the import ID and the rows: the company's database comes from its
// tier, and the person's right to import is read again from D1 right before a write.

import { lookupRole } from "../auth/companies";
import { planReader } from "../billing/run-time-plan";
import { type EventsProducer, publishEvents } from "../events/publish";
import { todayUtc } from "../sales/periods";
import { type RouterEnv, TenantSetupError, withTenant } from "../tenancy/router";
import { type TierEnv, resolveTier } from "../tenancy/tier";
import { ImportBatch } from "./message";
import { mayPass, retryDelay } from "./retry";
import { applyBatch, giveUpRows } from "./store";

/** What the consumers need: the tenant databases, the tier cache and the sign-in database. */
export interface ImportEnv extends RouterEnv, TierEnv {
  DB: D1Database;
  /** Step 15: the events queue, for a batch that took the month's sales to the target. */
  EVENTS: EventsProducer;
}

/** What every line about a message starts with: the company first, then what traces it. Never a row's values. */
type About = { org: string; request: string; import: string; batch: number; attempt: number };

/** Handles a delivery from the main queue. */
export async function handleImportBatches(batch: MessageBatch<unknown>, env: ImportEnv): Promise<void> {
  for (const message of batch.messages) await handleImportMessage(message, env);
}

/** Handles a delivery from the dead-letter queue: batches that failed all four of their tries. */
export async function handleDeadBatches(batch: MessageBatch<unknown>, env: ImportEnv): Promise<void> {
  for (const message of batch.messages) await handleDeadMessage(message, env);
}

async function handleImportMessage(message: Message<unknown>, env: ImportEnv): Promise<void> {
  // 1. The schema. Trying again can't fix a message that fails it.
  const parsed = ImportBatch.safeParse(message.body);
  if (!parsed.success) {
    logInvalid("import.batch.invalid", message, parsed.error);
    message.ack();
    return;
  }
  const body = parsed.data;
  const { orgId, userId, requestId } = body.envelope;
  const about = aboutOf(body, message);

  try {
    // 2. Where the company's rows live.
    const tier = await resolveTier(env, { orgId, requestId });
    // 3. One write transaction under the rules, for the envelope's company only. Authority at run
    // time (AGENTS.md): applyBatch reads the starter's role inside it, and the company's plan (step
    // 20), once it holds the import's lock, right before it writes.
    const readRole = () => lookupRole(env.DB, userId, orgId);
    const readPlan = planReader(env, { orgId, requestId });
    const outcome = await withTenant({ orgId, tier, requestId }, env, "write", (db) => applyBatch(db, body, readRole, readPlan, todayUtc()));
    // Step 15: after commit, the batch's event goes to the events queue. A send that fails is logged
    // and left to the hourly relay; the batch is still done.
    await publishEvents(env.EVENTS, body.envelope, outcome.eventIds ?? []);
    const event = `import.batch.${outcome.event}`;
    if (outcome.event === "written") console.log(JSON.stringify({ ...about, event, done: outcome.done, failed: outcome.failed }));
    else if (outcome.event === "unknown_import") console.error(JSON.stringify({ ...about, event, why: outcome.why }));
    else console.log(JSON.stringify({ ...about, event }));
    message.ack();
  } catch (error) {
    afterError(message, about, error, "import.batch.unknown_company", "import.batch.retry");
  }
}

async function handleDeadMessage(message: Message<unknown>, env: ImportEnv): Promise<void> {
  // The same checks as the main queue: the schema, the company and the import (research R11).
  const parsed = ImportBatch.safeParse(message.body);
  if (!parsed.success) {
    logInvalid("import.dead.invalid", message, parsed.error);
    message.ack();
    return;
  }
  const body = parsed.data;
  const { orgId, requestId } = body.envelope;
  const about = aboutOf(body, message);

  try {
    const tier = await resolveTier(env, { orgId, requestId });
    // No order is written here, so the starter's role isn't read: the rows not recorded yet are
    // only marked failed, so the import can finish.
    const outcome = await withTenant({ orgId, tier, requestId }, env, "write", (db) => giveUpRows(db, body));
    if (outcome.event === "gave_up") console.log(JSON.stringify({ ...about, event: "import.dead.gave_up", failed: outcome.failed }));
    else if (outcome.event === "unknown_import") console.error(JSON.stringify({ ...about, event: "import.dead.invalid", why: outcome.why }));
    else console.log(JSON.stringify({ ...about, event: "import.dead.import_failed" }));
    message.ack();
  } catch (error) {
    afterError(message, about, error, "import.dead.invalid", "import.dead.retry");
  }
}

/** The line every log about a parsed message starts with. */
function aboutOf(body: ImportBatch, message: Message<unknown>): About {
  return { org: body.envelope.orgId, request: body.envelope.requestId, import: body.import_id, batch: body.batch, attempt: message.attempts };
}

/**
 * After an error, research R10: a tier naming a database this Worker doesn't have can't be fixed by
 * trying again, so the message is acknowledged. Anything else may pass: the database, D1 or the tier
 * lookup didn't answer. Nothing of the batch was saved, so it is tried again after a wait that grows
 * with each try (30 s, 2 min, 5 min). After its last try a main-queue batch goes to the dead-letter
 * queue, and a dead-letter batch is dropped (research R11, a known limit).
 */
function afterError(message: Message<unknown>, about: About, error: unknown, unknownEvent: string, retryEvent: string): void {
  if (!mayPass(error)) {
    const ref = error instanceof TenantSetupError ? error.reference : undefined;
    console.error(JSON.stringify({ ...about, event: unknownEvent, why: "unknown_company", ref }));
    message.ack();
    return;
  }
  const delaySeconds = retryDelay(message.attempts);
  console.error(JSON.stringify({ ...about, event: retryEvent, error: errorName(error), code: errorCode(error), delay: delaySeconds }));
  message.retry({ delaySeconds });
}

/** Logs a message that failed the schema: its ID, its try and where it failed, never its values. */
function logInvalid(event: string, message: Message<unknown>, error: { issues: { path: PropertyKey[]; code: string }[] }): void {
  const [issue] = error.issues;
  const where = issue === undefined ? "" : `${issue.path.map(String).join(".") || "(message)"}: ${issue.code}`;
  console.error(JSON.stringify({ org: null, request: null, message: message.id, attempt: message.attempts, event, issue: where }));
}

/** An error's class name, which says what failed without its message (which may hold values). */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** A database error's code, such as Postgres's 40P01, when it has one. */
function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}
