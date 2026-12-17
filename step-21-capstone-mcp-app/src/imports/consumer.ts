// Works through imports in the background, a piece at a time. src/index.ts hands the two queues' messages to this file.
//
// - A queue delivers at least once. So a piece takes only the rows that are still waiting, and the rows' outcomes are
//   saved in the same transaction as what they did: a piece that comes again finds nothing left to do.
// - Nobody's rights are taken from the message. The role of the person who started the import is read from D1 in that
//   same transaction, right before anything is written. If they aren't a manager of the company any more, the whole
//   import stops there, and every row that was left says why.
// - A piece that fails for a reason of the server's own, such as a database that is away, is tried again after a wait
//   (src/imports/retry.ts). After the last try it goes to the dead-letter queue, whose consumer marks its rows as failed.
//
// The log lines name the company, the request, the import and its lines, and never what a row says.

import { lookupRole } from "../auth/companies";
import { type TenantDb, withTenant } from "../tenancy/db";
import { applyRows } from "./apply";
import { ImportPiece } from "./queue";
import { MAX_RETRIES, retryDelay } from "./retry";
import { failWaiting, saveOutcomes, takeRows } from "./store";

/** What the consumer itself needs of the Worker's bindings: the sign-in data, for the person's role. */
type ConsumerEnv = Pick<Env, "DB">;

/** What a piece's log line says besides whose it is. */
type Report = { event: string } & Record<string, string | number>;

export const NOT_A_MANAGER = "Not tried: the person who started this import is no longer a manager of this company.";
export const GAVE_UP = `Not done: the server couldn't work through this part of the list in ${MAX_RETRIES + 1} tries. Nothing of this row was saved. Import it again.`;

/** The import isn't there. It may still be being saved, so the piece is tried again. */
class UnknownImportError extends Error {
  override name = "UnknownImportError";
}

/** Handles the imports' queue. */
export async function handlePieces(batch: MessageBatch<unknown>, env: ConsumerEnv): Promise<void> {
  for (const message of batch.messages) {
    await handle(message, async (db, piece): Promise<Report> => {
      const { orgId, userId } = piece.envelope;
      const work = await takeRows(db, userId, piece);
      if (work === undefined) throw new UnknownImportError();
      if (work.rows.length === 0) return { event: "import.piece.repeated" };
      if ((await lookupRole(env.DB, userId, orgId)) !== "manager") {
        return { event: "import.stopped", failed: await failWaiting(db, piece.import, NOT_A_MANAGER) };
      }
      const outcomes = await applyRows(db, { userId }, work);
      await saveOutcomes(db, piece.import, outcomes);
      const failed = outcomes.filter((outcome) => outcome.problem !== undefined).length;
      return { event: "import.piece.done", done: outcomes.length - failed, failed };
    });
  }
}

/** Handles the dead-letter queue: pieces that failed on every try. Nothing is imported here, so no role is needed. */
export async function handleDeadPieces(batch: MessageBatch<unknown>): Promise<void> {
  for (const message of batch.messages) {
    await handle(message, async (db, piece): Promise<Report> => {
      const work = await takeRows(db, piece.envelope.userId, piece);
      // It was never saved, so there is nothing to mark.
      if (work === undefined) return { event: "import.piece.unknown" };
      return { event: "import.piece.gave_up", failed: await failWaiting(db, piece.import, GAVE_UP, piece) };
    });
  }
}

/** One message: checked, worked through in one transaction of its company, and then taken off the queue or tried again. */
async function handle(message: Message<unknown>, work: (db: TenantDb, piece: ImportPiece) => Promise<Report>): Promise<void> {
  const parsed = ImportPiece.safeParse(message.body);
  if (!parsed.success) {
    // Only this Worker sends here, so this is a fault in the code. Trying again can't mend it.
    console.error(JSON.stringify({ org: null, request: null, event: "import.piece.invalid", message: message.id }));
    message.ack();
    return;
  }
  const piece = parsed.data;
  const { orgId, requestId } = piece.envelope;
  const about = { org: orgId, request: requestId, import: piece.import, first: piece.first, last: piece.last, attempt: message.attempts };
  const started = Date.now();
  try {
    const report = await withTenant({ orgId, requestId }, "write", (db) => work(db, piece));
    console.log(JSON.stringify({ ...about, ...report, ms: Date.now() - started }));
    message.ack();
  } catch (error) {
    const delaySeconds = retryDelay(message.attempts);
    const code = (error as { code?: unknown } | null)?.code;
    console.error(
      JSON.stringify({
        ...about,
        event: "import.piece.failed",
        error: error instanceof Error ? error.name : typeof error,
        ...(typeof code === "string" ? { code } : {}),
        again_in: delaySeconds,
      }),
    );
    message.retry({ delaySeconds });
  }
}
