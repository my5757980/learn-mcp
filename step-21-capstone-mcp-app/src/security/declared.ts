// What a request declared it supports, from its 2026-07-28 `_meta` envelope. A client declares its abilities on
// each request, so each call is checked on its own.

import { CLIENT_CAPABILITIES_META_KEY } from "@modelcontextprotocol/server";

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Whether the request declared form elicitation: `elicitation.form`, or a bare `elicitation: {}`, which the spec
 * reads as form mode. URL mode alone can't show a confirmation form.
 */
export function declaresForms(envelope: unknown): boolean {
  if (!isObject(envelope)) return false;
  const declared = envelope[CLIENT_CAPABILITIES_META_KEY];
  const elicitation = isObject(declared) ? declared.elicitation : undefined;
  if (!isObject(elicitation)) return false;
  return Object.keys(elicitation).length === 0 || isObject(elicitation.form);
}
