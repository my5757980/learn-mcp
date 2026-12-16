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
//
// Each confirmation works once (step 20). It carries an ID of its own, and the person's own Durable Object
// remembers the ones they used, so a confirmed call that is sent again never does the thing twice.
//
// Step 20 uses the same seal to ask the person to open a page outside the chat (URL-mode elicitation):
// `askToOpen` and `answerToOpen`, at the end of this file.

import {
  type InputRequiredResult,
  type ServerContext,
  acceptedContent,
  createRequestStateCodec,
  inputRequired,
  inputResponse,
} from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { userState } from "../state/user-state-client";
import { declaresForms, declaresLinks } from "../tasks/declared";
import type { TenantContext } from "../tenant";
import { draftUnreachableResult } from "../tools/draft-view";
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

/**
 * What the sealed state holds: the tool's name, for the person reading it, and a confirmation's own ID, by
 * which it is used once. Nothing secret.
 */
type Sealed = { tool: string; id?: string };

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

/** The call an answer is bound to: its tool and its parsed arguments. */
type BoundCall = Pick<ConfirmRequest, "tool" | "args">;

/** The key, or null when it is missing or too short: then nothing can be sealed or checked. */
function stateKey(): string | null {
  const key = env.CONFIRM_STATE_KEY;
  return typeof key === "string" && key.length >= MIN_KEY_LENGTH ? key : null;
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
function codecFor(key: string, ctx: TenantContext, request: BoundCall, ttlSeconds = CONFIRM_TTL_SECONDS) {
  return createRequestStateCodec<Sealed>({
    key,
    ttlSeconds,
    bind: () => bindValue(ctx, request.tool, request.args),
  });
}

/** What a sealed state turned out to be: good for this call, with its ID, or the reason it isn't. */
type Checked = { good: true; id: string | undefined } | { good: false; reason: string };

/** Checks the seal, the expiry and the binding. */
async function check(codec: ReturnType<typeof codecFor>, sealed: string, extra: ServerContext, tool: string): Promise<Checked> {
  try {
    const payload = await codec.verify(sealed, extra);
    return payload.tool === tool ? { good: true, id: payload.id } : { good: false, reason: "bind" };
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

/** The refusal: nothing changed, why, and how to start again. */
function refused(ctx: TenantContext, request: ConfirmRequest, reason: string): Confirmation {
  logRefused(ctx, request.tool, reason);
  return {
    confirmed: false,
    result: errorResult(
      `Not done: the confirmation ${REASONS[reason]}. Nothing was changed. ` +
        `Call ${request.tool} again without a confirmation to start over.`,
    ),
  };
}

/** The refusal of a confirmation that was used already. It never says that nothing was changed: the first call may have done it. */
function usedAlready(ctx: TenantContext, request: ConfirmRequest): Confirmation {
  logRefused(ctx, request.tool, "used");
  return {
    confirmed: false,
    result: errorResult(
      "Not done again: this confirmation was used already, and each one works once. The earlier call may have done it, so check " +
        `that first. To do it once more, call ${request.tool} again without a confirmation.`,
    ),
  };
}

/**
 * The last check before a tool acts: a confirmation works once. Without it, one confirmed call that is sent
 * again within its 5 minutes would start and charge a second report, or import the same orders twice. The
 * person's own object decides, one call at a time; when it can't be reached, nothing is confirmed.
 */
async function useOnce(ctx: TenantContext, request: ConfirmRequest, id: string | undefined): Promise<Confirmation> {
  // Every confirmation this version makes has an ID.
  if (id === undefined) return refused(ctx, request, "malformed");
  let first: boolean;
  try {
    first = await userState(ctx).useConfirmation(id);
  } catch (error) {
    const text = "Not done: the confirmation couldn't be checked just now. Nothing was changed. Try again in a few seconds.";
    return { confirmed: false, result: draftUnreachableResult(request.tool, ctx, error, text) };
  }
  return first ? { confirmed: true } : usedAlready(ctx, request);
}

/** A typed word as the person meant it: spaces around it and capitals don't matter. */
const normalize = (typed: string) => typed.trim().toUpperCase();

/** Whether a call brings an answer to an earlier question, in either of the two ways. */
export function bringsAnswer(extra: ServerContext, confirmation: string | undefined): boolean {
  return confirmation !== undefined || extra.mcpReq.inputResponses !== undefined || extra.mcpReq.requestState() !== undefined;
}

/**
 * Asks for, or checks, the person's confirmation of `request`. Returns `{ confirmed: true }` only when
 * the tool may act now; otherwise the answer to return, after which nothing has changed.
 */
export async function confirm(extra: ServerContext, ctx: TenantContext, request: ConfirmRequest): Promise<Confirmation> {
  const key = stateKey();
  if (key === null) {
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
    const checked = await check(codec, request.confirmation, extra, request.tool);
    return checked.good ? useOnce(ctx, request, checked.id) : refused(ctx, request, checked.reason);
  }

  // 2: a retry of an input_required answer carries the form's answer and the state.
  const responses = extra.mcpReq.inputResponses;
  const state = extra.mcpReq.requestState();
  if (responses !== undefined || state !== undefined) {
    if (typeof state !== "string") return refused(ctx, request, "missing");
    const checked = await check(codec, state, extra, request.tool);
    if (!checked.good) return refused(ctx, request, checked.reason);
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
    // Only a yes uses it up: after a no or a wrong word the person may still answer the same form.
    return useOnce(ctx, request, checked.id);
  }

  // 1: the first call. Seal this call's binding, then ask.
  const sealed = await codec.mint({ tool: request.tool, id: crypto.randomUUID() }, extra);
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

// ---- Step 20: a page the person opens outside the chat (URL-mode elicitation) ----
//
// A payment, or anything else with a secret in it, must never pass through the chat. So the server gives
// the client an address, the client shows the person where it leads and asks, and the page opens in their
// own browser. The person's answer says only that they agreed to open it. What they did there, the server
// learns from its own records, never from the answer.

/** The key of the page in `inputRequests`, and of the person's answer in `inputResponses`. */
export const OPEN_INPUT = "open_page";

/** What a tool asks the person to open. */
export interface OpenRequest extends BoundCall {
  /** What the page is for, in one or two sentences. */
  message: string;
  /** Holds no personal data, and signs nobody in: the page checks for itself who opened it. */
  url: string;
  /** How long an answer is good for, in seconds: as long as the link is. */
  ttlSeconds: number;
}

/**
 * The answer that asks the person to open a page, or null when the client can't show one: the tool then
 * gives the link as text. The state is sealed and bound to this call, as a confirmation's is.
 */
export async function askToOpen(extra: ServerContext, ctx: TenantContext, request: OpenRequest): Promise<InputRequiredResult | null> {
  const key = stateKey();
  if (key === null || !declaresLinks(extra.mcpReq.envelope)) return null;
  const { message, url, ttlSeconds } = request;
  return inputRequired({
    inputRequests: { [OPEN_INPUT]: inputRequired.elicitUrl({ message, url }) },
    requestState: await codecFor(key, ctx, request, ttlSeconds).mint({ tool: request.tool }, extra),
  });
}

/** What a call brings back: nothing yet, the person's answer, or a refusal to return as it is. */
export type OpenAnswer =
  | { kind: "none" }
  | { kind: "answer"; action: "accept" | "decline" | "cancel" }
  | { kind: "refused"; result: ReturnType<typeof errorResult> };

/**
 * Reads the person's answer to `askToOpen`. It counts only with the state that came with the question,
 * unchanged, unexpired and bound to this company, this person and this call.
 */
export async function answerToOpen(extra: ServerContext, ctx: TenantContext, request: BoundCall & Pick<OpenRequest, "ttlSeconds">): Promise<OpenAnswer> {
  const responses = extra.mcpReq.inputResponses;
  const state = extra.mcpReq.requestState();
  if (responses === undefined && state === undefined) return { kind: "none" };

  const key = stateKey();
  const checked: Checked =
    key === null || typeof state !== "string"
      ? { good: false, reason: "missing" }
      : await check(codecFor(key, ctx, request, request.ttlSeconds), state, extra, request.tool);
  if (!checked.good) {
    logRefused(ctx, request.tool, checked.reason);
    // "has expired" without the 5 minutes: this answer had longer.
    const why = checked.reason === "expired" ? "has expired" : REASONS[checked.reason];
    return { kind: "refused", result: errorResult(`The answer ${why}. Nothing was changed. Call ${request.tool} again to start over.`) };
  }
  const answer = inputResponse(responses, OPEN_INPUT);
  // Anything that isn't a plain "accept" is a no.
  return { kind: "answer", action: answer.kind === "elicit" ? answer.action : "cancel" };
}
