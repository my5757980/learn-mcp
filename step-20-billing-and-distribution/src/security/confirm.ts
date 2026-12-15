// Step 16: confirmation before a destructive or irreversible action (spec.md US3, FR-003, FR-004;
// plan.md, decision 2; the MCP elicitation and multi round-trip request docs).
//
// A confirmed tool calls `confirm` after its own checks (the change limit, the role, the arguments)
// and before it changes anything. There are three ways in:
//
// 1. The first call, from a client that declares form elicitation in its 2026-07-28 envelope: the
//    answer is `input_required` with a form that says exactly what will happen and asks the person to
//    type the tool's word, plus a sealed `requestState`. The client shows the form and calls again with
//    the person's answer and the same `requestState`.
// 2. That retry: the state must be there, unchanged, unexpired and bound to this call; the form must be
//    accepted and the typed word must match. Only then does the tool act.
// 3. A client without forms (or a 2025 one): the first call changes nothing and returns a summary and a
//    sealed confirmation; a second call with the same arguments and `confirmation` acts.
//
// The seal is the MCP SDK's createRequestStateCodec: HMAC-SHA256 with the CONFIRM_STATE_KEY secret,
// a 5-minute expiry, and a constant-time check. The codec binds only what `bind` gives it, so `bindValue`
// below is the whole binding: the company and the person from the verified token, the tool's name, and
// its arguments in canonical JSON. A state replayed by anyone else, for another call, or after 5 minutes
// is refused. The state is signed, not encrypted: it holds the tool's name and nothing secret.

import {
  type InputRequiredResult,
  type ServerContext,
  acceptedContent,
  createRequestStateCodec,
  inputRequired,
} from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { declaresForms } from "../tasks/declared";
import type { TenantContext } from "../tenant";
import { errorResult } from "../tools/results";
import { canonicalJson } from "./canonical";

/** How long a confirmation stays valid. */
export const CONFIRM_TTL_SECONDS = 300;

/** The shortest key the codec accepts (32 bytes); the server refuses to confirm with less. */
const MIN_KEY_LENGTH = 32;

/** The key of the form in `inputRequests`, and of its answer in `inputResponses`. */
export const CONFIRM_INPUT = "confirm";

/** Marks the binding as this server's, version 1, so no other use of the key can produce it. */
const BIND_PREFIX = "stockroom.confirm.v1";

/** What the sealed state holds: the tool's name, for the person reading it. Nothing secret. */
type Sealed = { tool: string };

/**
 * The optional argument of every confirmed tool, for clients without forms. Its description tells the
 * model to leave it out at first and to send back only what the first call returned.
 */
export const confirmationInput = z
  .string()
  .min(1)
  .max(1000)
  .optional()
  .describe(
    "Leave this out at first. Only on a second call, after the person agreed: the confirmation the first call returned, unchanged.",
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
  /** The word the person types to confirm, in capitals, such as REMOVE. */
  word: string;
  /** Exactly what will happen, in one or two sentences. */
  summary: string;
}

/** Either the tool may act, or the answer to return instead. */
export type Confirmation =
  | { confirmed: true }
  | { confirmed: false; result: ReturnType<typeof errorResult> | InputRequiredResult };

/** The whole binding: company, person, tool and canonical arguments, as one JSON array. */
export function bindValue(ctx: Pick<TenantContext, "orgId" | "userId">, tool: string, args: Record<string, unknown>): string {
  return JSON.stringify([BIND_PREFIX, ctx.orgId, ctx.userId, tool, canonicalJson(args)]);
}

/** Why a sealed confirmation was refused, in words for the person. */
const REASONS: Record<string, string> = {
  expired: "has expired (a confirmation lasts 5 minutes)",
  bind: "was made for a different call: other arguments, another person or another company",
  mac: "has been changed",
  malformed: "isn't a confirmation this server made",
  missing: "is missing",
};

/** The codec for one call: the key, the expiry and this call's binding. */
function codecFor(key: string, ctx: TenantContext, request: ConfirmRequest) {
  return createRequestStateCodec<Sealed>({
    key,
    ttlSeconds: CONFIRM_TTL_SECONDS,
    bind: () => bindValue(ctx, request.tool, request.args),
  });
}

/** Undefined when `sealed` is good for this call, or the reason it isn't. */
async function check(
  codec: ReturnType<typeof codecFor>,
  sealed: string,
  extra: ServerContext,
  tool: string,
): Promise<string | undefined> {
  try {
    const payload = await codec.verify(sealed, extra);
    return payload.tool === tool ? undefined : "bind";
  } catch (error) {
    // The codec throws a fixed reason code, never the payload or the binding.
    const reason = error instanceof Error ? error.message : "malformed";
    return Object.hasOwn(REASONS, reason) ? reason : "malformed";
  }
}

/** The refusal: nothing changed, why, and how to start again. One log line, naming no person. */
function refused(ctx: TenantContext, request: ConfirmRequest, reason: string): Confirmation {
  console.log(
    JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "confirmation.refused", tool: request.tool, reason }),
  );
  return {
    confirmed: false,
    result: errorResult(
      `Not done: the confirmation ${REASONS[reason]}. Nothing was changed. ` +
        `Call ${request.tool} again without a confirmation to start over.`,
    ),
  };
}

/** A typed word as the person meant it: spaces around it and capitals don't matter. */
const normalize = (typed: string) => typed.trim().toUpperCase();

/**
 * Asks for, or checks, the person's confirmation of `request`. Returns `{ confirmed: true }` only when
 * the tool may act now; otherwise the answer to return, after which nothing has changed.
 */
export async function confirm(extra: ServerContext, ctx: TenantContext, request: ConfirmRequest): Promise<Confirmation> {
  const key = env.CONFIRM_STATE_KEY;
  if (typeof key !== "string" || key.length < MIN_KEY_LENGTH) {
    // Fail closed: without the key nothing can be confirmed, so nothing destructive runs.
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "confirmation.not_configured", tool: request.tool }));
    return {
      confirmed: false,
      result: errorResult(`${request.tool} can't ask for a confirmation on this server yet, so nothing was changed.`),
    };
  }
  const codec = codecFor(key, ctx, request);

  // 3, second call: a client without forms sends the sealed confirmation back as an argument.
  if (request.confirmation !== undefined) {
    const problem = await check(codec, request.confirmation, extra, request.tool);
    return problem === undefined ? { confirmed: true } : refused(ctx, request, problem);
  }

  // 2: a retry of an input_required answer carries the form's answer and the state.
  const responses = extra.mcpReq.inputResponses;
  const state = extra.mcpReq.requestState();
  if (responses !== undefined || state !== undefined) {
    if (typeof state !== "string") return refused(ctx, request, "missing");
    const problem = await check(codec, state, extra, request.tool);
    if (problem !== undefined) return refused(ctx, request, problem);
    const answer = TypedAnswer.safeParse(acceptedContent(responses, CONFIRM_INPUT));
    if (!answer.success) {
      return { confirmed: false, result: errorResult(`Not done: the person didn't confirm. Nothing was changed.`) };
    }
    if (normalize(answer.data.typed) !== request.word) {
      return {
        confirmed: false,
        result: errorResult(`Not done: the typed word didn't match ${request.word}. Nothing was changed.`),
      };
    }
    return { confirmed: true };
  }

  // 1: the first call. Seal this call's binding, then ask.
  const sealed = await codec.mint({ tool: request.tool }, extra);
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
        requestState: sealed,
      }),
    };
  }
  return {
    confirmed: false,
    result: errorResult(
      `Not done yet: this needs the person's confirmation. ${request.summary} ` +
        `Ask them. Only if they agree, call ${request.tool} again with the same arguments and ` +
        `confirmation set to ${JSON.stringify(sealed)}. It is good for 5 minutes, for this call only.`,
    ),
  };
}
