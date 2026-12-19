// Confirmation before an action that commits money, takes access away, or changes many things at once.
//
// A confirmed tool calls `confirm` after its own checks (the role, the arguments, the order's state) and before
// it changes anything. There are three ways in:
//
// 1. The first call, from a client that declares form elicitation in its 2026-07-28 envelope: the answer is
//    `input_required` with a form that says exactly what will happen and asks the person to type the tool's
//    word, plus a sealed `requestState`. The client shows the form and calls again with the person's answer and
//    the same `requestState`.
// 2. That retry: the state must be there, unchanged, unexpired and bound to this call; the form must be accepted
//    and the typed word must match. Only then does the tool act.
// 3. A client without forms (or a 2025 one): the first call changes nothing and returns a summary and a short
//    confirmation, which the model copies into a second call with the same arguments; that one acts.
//
// The forms' seal is the MCP SDK's createRequestStateCodec: HMAC-SHA256 with the CONFIRM_STATE_KEY secret, a 5-minute
// expiry, and a constant-time check. The codec binds only what `bind` gives it, so `bindValue` below is the whole
// binding: the company and the person from the verified token, the tool's name, and its arguments in canonical
// JSON. A state replayed by anyone else, for another call, or after 5 minutes is refused. The state is signed, not
// encrypted: it holds the tool's name and a random ID, and nothing secret. The confirmation that a model copies has the
// same key, binding and expiry in 36 characters (short-seal.ts).
//
// Each confirmation works once. The tool calls `spend` inside the same transaction as its change, which writes the
// confirmation's ID in used_confirmations (migration 0002). Either both are saved or neither is, so a call that is
// sent again never does the thing twice, and a call that failed can be sent again.

import {
  type InputRequiredResult,
  type ServerContext,
  acceptedContent,
  createRequestStateCodec,
  inputRequired,
} from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { type TenantDb, sql } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { errorResult } from "../tools/results";
import { canonicalJson } from "./canonical";
import { declaresForms } from "./declared";
import { type Checked, openShort, sealShort } from "./short-seal";

/** How long a confirmation stays valid. */
export const CONFIRM_TTL_SECONDS = 300;

/** The shortest key the codec accepts (32 bytes); the server refuses to confirm with less. */
const MIN_KEY_LENGTH = 32;

/** The key of the form in `inputRequests`, and of its answer in `inputResponses`. */
export const CONFIRM_INPUT = "confirm";

/** Marks the binding as this server's, version 1, so no other use of the key can produce it. */
const BIND_PREFIX = "stockroom.inventory.confirm.v1";

/** What the sealed state holds: the tool's name, for the person reading it, and the confirmation's own ID. */
type Sealed = { tool: string; id: string };

/**
 * The optional argument of every confirmed tool, for clients without forms. Its description tells the model to
 * leave it out at first and to send back only what the first call returned.
 */
export const confirmationInput = z
  .string()
  .min(1)
  .max(100)
  .optional()
  .describe(
    "Leave this out at first. Only on a second call, after the user said yes: the confirmation that the first call returned, copied exactly.",
  );

/** The person's answer in the form: the word they typed. */
const TypedAnswer = z.object({ typed: z.string().max(100) });

/** What a confirmed tool asks for. */
export interface ConfirmRequest {
  /** The tool's name. */
  tool: string;
  /** The tool's parsed arguments, without `confirmation`. */
  args: Record<string, unknown>;
  /** The `confirmation` argument, when a client without forms sends one back. */
  confirmation: string | undefined;
  /** The word the person types to confirm, in capitals, such as APPROVE. */
  word: string;
  /** Exactly what will happen, in one or two sentences. */
  summary: string;
}

/** Either the tool may act, after spending `id`, or the answer to return instead. */
export type Confirmation =
  | { confirmed: true; id: string }
  | { confirmed: false; result: ReturnType<typeof errorResult> | InputRequiredResult };

/** The whole binding: company, person, tool and canonical arguments, as one JSON array. */
export function bindValue(ctx: Pick<TenantContext, "orgId" | "userId">, tool: string, args: Record<string, unknown>): string {
  return JSON.stringify([BIND_PREFIX, ctx.orgId, ctx.userId, tool, canonicalJson(args)]);
}

/** The key, or null when it is missing or too short: then nothing can be sealed or checked. */
function stateKey(): string | null {
  const key = env.CONFIRM_STATE_KEY;
  return typeof key === "string" && key.length >= MIN_KEY_LENGTH ? key : null;
}

/** Why a sealed confirmation was refused, in words for the person. */
const REASONS: Record<string, string> = {
  expired: "has expired (a confirmation lasts 5 minutes)",
  bind: "was made for a different call: other arguments, another person or another company",
  mac: "was copied wrong or changed",
  malformed: "isn't a confirmation this server made",
  missing: "is missing",
};

/** The forms' codec for one call: the key, the expiry and this call's binding. */
const codecFor = (key: string, binding: string) =>
  createRequestStateCodec<Sealed>({ key, ttlSeconds: CONFIRM_TTL_SECONDS, bind: () => binding });

const CONFIRMATION_ID = /^[0-9a-f-]{36}$/;

/** Checks the seal, the expiry and the binding of a form's state. */
async function check(codec: ReturnType<typeof codecFor>, sealed: string, extra: ServerContext, tool: string): Promise<Checked> {
  try {
    const payload = await codec.verify(sealed, extra);
    if (payload.tool !== tool) return { good: false, reason: "bind" };
    return CONFIRMATION_ID.test(payload.id) ? { good: true, id: payload.id } : { good: false, reason: "malformed" };
  } catch (error) {
    // The codec throws a fixed reason code, never the payload or the binding.
    const reason = error instanceof Error ? error.message : "malformed";
    return { good: false, reason: Object.hasOwn(REASONS, reason) ? reason : "malformed" };
  }
}

/** One log line for a refused answer, naming no person. */
function logRefused(ctx: TenantContext, tool: string, reason: string): void {
  console.log(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "confirmation.refused", tool, reason }));
}

/** The refusal: nothing changed, why, and what to do next. A model that copied it wrong can copy it again. */
function refused(ctx: TenantContext, request: ConfirmRequest, reason: string): Confirmation {
  logRefused(ctx, request.tool, reason);
  const slip = request.confirmation !== undefined && (reason === "mac" || reason === "malformed");
  return {
    confirmed: false,
    result: errorResult(
      `Not done: the confirmation ${REASONS[reason]}. Nothing was changed. ` +
        (slip
          ? `Send it again exactly as it was given, or call ${request.tool} without one to start over.`
          : `Call ${request.tool} again without a confirmation to start over.`),
    ),
  };
}

/** A typed word as the person meant it: spaces around it and capitals don't matter. */
const normalize = (typed: string) => typed.trim().toUpperCase();

/**
 * Asks for, or checks, the person's confirmation of `request`. Returns `{ confirmed: true, id }` only when the
 * tool may act now, and the tool must then `spend` the ID in the same transaction as its change. Otherwise it
 * returns the answer to give back, and nothing has changed.
 */
export async function confirm(extra: ServerContext, ctx: TenantContext, request: ConfirmRequest): Promise<Confirmation> {
  const key = stateKey();
  if (key === null) {
    // Fail closed: without the key nothing can be confirmed, so nothing that needs it runs.
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "confirmation.not_configured", tool: request.tool }));
    return {
      confirmed: false,
      result: errorResult(`${request.tool} can't ask for a confirmation on this server yet, so nothing was changed.`),
    };
  }
  const binding = bindValue(ctx, request.tool, request.args);

  // 3, second call: a client without forms sends the confirmation back as an argument.
  if (request.confirmation !== undefined) {
    const checked = await openShort(key, binding, request.confirmation);
    return checked.good ? { confirmed: true, id: checked.id } : refused(ctx, request, checked.reason);
  }

  const codec = codecFor(key, binding);

  // 2: a retry of an input_required answer carries the form's answer and the state.
  const responses = extra.mcpReq.inputResponses;
  const state = extra.mcpReq.requestState();
  if (responses !== undefined || state !== undefined) {
    if (typeof state !== "string") return refused(ctx, request, "missing");
    const checked = await check(codec, state, extra, request.tool);
    if (!checked.good) return refused(ctx, request, checked.reason);
    const answer = TypedAnswer.safeParse(acceptedContent(responses, CONFIRM_INPUT));
    if (!answer.success) {
      return { confirmed: false, result: errorResult("Not done: the user didn't confirm. Nothing was changed.") };
    }
    if (normalize(answer.data.typed) !== request.word) {
      return {
        confirmed: false,
        result: errorResult(`Not done: the typed word didn't match ${request.word}. Nothing was changed.`),
      };
    }
    return { confirmed: true, id: checked.id };
  }

  // 1: the first call. Ask, with this call's binding sealed.
  if (declaresForms(extra.mcpReq.envelope)) {
    return {
      confirmed: false,
      result: inputRequired({
        inputRequests: {
          [CONFIRM_INPUT]: inputRequired.elicit({
            message: `${request.summary} Type ${request.word} to confirm.`,
            // Only the word: a confirmation form never asks for a password, a token or payment details.
            requestedSchema: {
              type: "object",
              properties: {
                typed: {
                  type: "string",
                  title: `Type ${request.word} to confirm`,
                  description: `Type ${request.word} to go ahead, or cancel to change nothing.`,
                  maxLength: 100,
                },
              },
              required: ["typed"],
            },
          }),
        },
        requestState: await codec.mint({ tool: request.tool, id: crypto.randomUUID() }, extra),
      }),
    };
  }
  const confirmation = await sealShort(key, binding, Math.floor(Date.now() / 1000) + CONFIRM_TTL_SECONDS);
  return {
    confirmed: false,
    // "The user" and not "the person": invite_member and remove_member are about another person, and a model asked for
    // that one's consent.
    result: errorResult(
      `Not done yet: the user has to say yes first. ${request.summary}`,
      `Ask the user in this chat. Only after they say yes, call ${request.tool} again with the same arguments and ` +
        `confirmation set to "${confirmation}", copied exactly. It is good for 5 minutes, for this call only.`,
    ),
  };
}

/**
 * A confirmation that was spent already. The message never says that nothing was changed: the first call may have
 * done it.
 */
export class ConfirmationSpentError extends Error {
  override name = "ConfirmationSpentError";

  constructor() {
    super(
      "Not done again: this confirmation was used already, and each one works once. The earlier call may have done it, so " +
        "look first. To do it once more, call the tool again without a confirmation.",
    );
  }
}

const SPEND = sql`
  INSERT INTO public.used_confirmations (org_id, confirmation_id, expires_at)
  VALUES ($1, $2, now() + interval '1 hour')
  ON CONFLICT DO NOTHING
  RETURNING confirmation_id`;

/** Only the expired ones can go: the table's own policy says so too (migration 0002). */
const FORGET_EXPIRED = sql`DELETE FROM public.used_confirmations WHERE org_id = $1 AND expires_at < now()`;

/**
 * Spends a confirmation, in the transaction of the action it allows. Two calls with the same one wait for each
 * other here: the second finds it spent and throws, so its transaction changes nothing. An ID is kept for an hour,
 * long after its seal has expired.
 */
export async function spend(db: TenantDb, id: string): Promise<void> {
  const spent = await db.query(SPEND, id);
  if (spent.length === 0) throw new ConfirmationSpentError();
  await db.query(FORGET_EXPIRED);
}
