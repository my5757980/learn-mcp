// The params of events/poll, events/subscribe and events/unsubscribe, the subscription ID and the
// granted lifetime (specs/step-15-events/contracts/events-extension.md; research R9, R11, R13;
// plan.md "Changed while building").
//
// The params are strict: a company or a person in them, or any key the extension doesn't define, is
// refused (FR-017, FR-021). The company and the person always come from the verified token. The URL's
// own rules (https, a public host) are in webhook/url.ts, and the secret's form in webhook/sign.ts, so
// a refusal can say which one failed.

import { z } from "zod";
import { DEFAULT_TTL_MS, MAX_CURSOR_LENGTH, MAX_EVENTS, MAX_TTL_MS, MIN_TTL_MS } from "./names";

/** The request's own `_meta`, which the protocol may carry beside the params. */
const Meta = z.record(z.string(), z.unknown()).optional();

/** An event name. An unknown one passes here and is refused as NotFound, as the extension asks. */
const Name = z.string().max(100);

/** The arguments: none, so `{}`. Absent means `{}`, as for a tool call. */
const Arguments = z.strictObject({}).default({});

/** A cursor: absent means null ("start from now"), as the extension's text says. */
const Cursor = z.string().max(MAX_CURSOR_LENGTH).nullable().default(null);

export const PollParams = z.strictObject({
  name: Name,
  arguments: Arguments,
  cursor: Cursor,
  maxAgeMs: z.int().min(0).optional(),
  maxEvents: z.int().min(1).max(MAX_EVENTS).optional(),
  _meta: Meta,
});

export const SubscribeParams = z.strictObject({
  name: Name,
  arguments: Arguments,
  delivery: z.strictObject({
    mode: z.literal("webhook"),
    url: z.string(),
    secret: z.string(),
  }),
  cursor: Cursor,
  maxAgeMs: z.int().min(0).optional(),
  // Never refused for its size: "there is no rejection path for TTL values" (grantedTtlMs clamps it).
  ttlMs: z.int().nullable().optional(),
  _meta: Meta,
});

export const UnsubscribeParams = z.strictObject({
  name: Name,
  arguments: Arguments,
  delivery: z.strictObject({
    mode: z.literal("webhook").optional(),
    url: z.string(),
  }),
  _meta: Meta,
});

export type PollRequest = z.infer<typeof PollParams>;
export type SubscribeRequest = z.infer<typeof SubscribeParams>;
export type UnsubscribeRequest = z.infer<typeof UnsubscribeParams>;

/** The subscription key: who asked (company and person), where it delivers, and what it listens for. */
export type SubscriptionKey = { orgId: string; userId: string; url: string; name: string; arguments: Record<string, unknown> };

/** JSON with object keys sorted, so equal arguments always give the same text. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonicalJson(inner)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * The subscription's ID: sub_ and 32 hex characters of SHA-256 over the canonical key (research R11).
 * The same key always gives the same ID, so subscribing again refreshes one subscription. The parts
 * are a JSON list, so no text can move from one part into another. It routes deliveries; it is never
 * accepted as input and authorizes nothing.
 */
export async function subscriptionId(key: SubscriptionKey): Promise<string> {
  const canonical = canonicalJson([key.orgId, key.userId, key.url, key.name, key.arguments]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `sub_${hex.slice(0, 32)}`;
}

/**
 * The lifetime granted for a suggested ttlMs: 24 hours when there is none; otherwise the suggestion,
 * clamped to between 60 seconds and 7 days. A request for no expiry (null) gets 7 days: a finite
 * grant, which the extension allows a server that won't keep subscriptions forever.
 */
export function grantedTtlMs(ttlMs: number | null | undefined): number {
  if (ttlMs === undefined) return DEFAULT_TTL_MS;
  if (ttlMs === null) return MAX_TTL_MS;
  return Math.min(Math.max(ttlMs, MIN_TTL_MS), MAX_TTL_MS);
}
