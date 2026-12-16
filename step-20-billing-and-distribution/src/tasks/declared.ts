// What a request declared it supports, from its 2026-07-28 `_meta` envelope (specs/step-14-tasks/
// research.md R1, R3, R9). A client declares the extension on each request, so each call is checked on
// its own: the SDK has no per-method rule for tasks/*, and the tool's handler sees only the envelope.

import { CLIENT_CAPABILITIES_META_KEY } from "@modelcontextprotocol/server";
import { TASKS_EXTENSION } from "./names";

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/** The client capabilities in a request's envelope (or its raw `params._meta`), or null. */
function capabilities(envelope: unknown): Fields | null {
  if (!isObject(envelope)) return null;
  const declared = envelope[CLIENT_CAPABILITIES_META_KEY];
  return isObject(declared) ? declared : null;
}

/** Whether the request declared the Tasks extension: an object under its ID in `extensions`. */
export function declaresTasks(envelope: unknown): boolean {
  const extensions = capabilities(envelope)?.extensions;
  return isObject(extensions) && isObject(extensions[TASKS_EXTENSION]);
}

/**
 * Whether the request declared form elicitation: `elicitation.form`, or a bare `elicitation: {}`, which
 * the spec reads as form mode. URL mode alone can't show a confirmation form.
 */
export function declaresForms(envelope: unknown): boolean {
  const elicitation = capabilities(envelope)?.elicitation;
  if (!isObject(elicitation)) return false;
  return Object.keys(elicitation).length === 0 || isObject(elicitation.form);
}

/**
 * Step 20: whether the request declared URL-mode elicitation, `elicitation.url`: the client can ask the
 * person to open a page outside the chat. A bare `elicitation: {}` means forms only, so it doesn't count,
 * and a server must not send a mode the client didn't declare.
 */
export function declaresLinks(envelope: unknown): boolean {
  const elicitation = capabilities(envelope)?.elicitation;
  return isObject(elicitation) && isObject(elicitation.url);
}
