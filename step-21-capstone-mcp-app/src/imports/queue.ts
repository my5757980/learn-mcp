// Sends an import to the background. This is the only file that sends to a queue (ARCHITECTURE.md, R10).
//
// The rows are in the database already, so a message holds no business data: only which import, which lines, and the
// envelope with the company, the person and the request. It is small, whatever the list holds. The person's role isn't
// in it: the consumer reads that again when the piece's turn comes.

import { env } from "cloudflare:workers";
import { z } from "zod";
import { inSpan } from "../observability/spans";
import { Refusal } from "../refusal";
import { type TenantContext, envelopeFor, isSafeId } from "../tenant";
import type { GivenRow } from "./csv";

/** How many rows one message covers: 1,000 rows are 20 messages, which fit in one send. */
export const ROWS_PER_PIECE = 50;

/** The wait before the first piece is delivered, so that the import is saved by then. */
const DELAY_SECONDS = 2;

const id = z.string().refine(isSafeId);

/** A piece of an import, as it travels on the queue. The consumer checks every message against this. */
export const ImportPiece = z.strictObject({
  v: z.literal(1),
  envelope: z.strictObject({ orgId: id, userId: id, requestId: id }),
  import: z.int().min(1),
  first: z.int().min(2),
  last: z.int().min(2),
});
export type ImportPiece = z.infer<typeof ImportPiece>;

/** The messages for an import: its rows in order, up to fifty to a message. */
export function piecesOf(ctx: TenantContext, importNumber: number, rows: GivenRow[]): ImportPiece[] {
  return Array.from({ length: Math.ceil(rows.length / ROWS_PER_PIECE) }, (_, index) => {
    const piece = rows.slice(index * ROWS_PER_PIECE, (index + 1) * ROWS_PER_PIECE);
    return { v: 1, envelope: envelopeFor(ctx), import: importNumber, first: piece[0]!.line, last: piece.at(-1)!.line };
  });
}

/**
 * Sends the import's pieces. Call it last in the transaction that saves the import: when the queue doesn't take them,
 * it throws, and nothing of the import is saved. The other way round, pieces of an import that wasn't saved after all
 * find nothing to do.
 */
export async function queueImport(ctx: TenantContext, importNumber: number, rows: GivenRow[]): Promise<void> {
  const pieces = piecesOf(ctx, importNumber, rows);
  try {
    await inSpan("queue.send", { "tenant.org": ctx.orgId, "request.id": ctx.requestId, "import.number": importNumber, messages: pieces.length }, () =>
      env.IMPORTS.sendBatch(pieces.map((body) => ({ body })), { delaySeconds: DELAY_SECONDS }),
    );
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "import.send_failed", pieces: pieces.length, error: kind }));
    throw new Refusal("The import couldn't be started, because the server's queue didn't answer. Nothing was changed. Try again in a moment.");
  }
}
