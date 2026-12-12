// One checked, signed POST to a webhook, and the verification handshake (specs/step-15-events/
// contracts/event-delivery.md "URL rules", "The webhook request", "Outcomes" and "The handshake";
// research R10, R11). Every request goes through the outbound seam (transport.ts), which tests replace.
//
// Before each request the URL is checked again and its host looked up: every address must be globally
// routable, or nothing is sent. A request never follows a redirect, gives up after 5 seconds, and reads
// at most 4 KiB of the answer. Nothing here logs a URL, a secret, a signature or a body.
import type { CallbackFailure } from "../errors";
import { ResolveError } from "./resolve";
import { constantTimeEqual, newChallenge, newWebhookId, signatureHeader } from "./sign";
import { transport } from "./transport";
import { checkWebhookUrl, isGloballyRoutable } from "./url";

/** How long one request may take. */
export const SEND_TIMEOUT_MS = 5000;

/** The most of an answer that is read. */
export const MAX_ANSWER_BYTES = 4096;

/** A host lookup: the transport's, or one that caches answers for one queue invocation. */
export type Resolve = (host: string) => Promise<string[]>;

/** A lookup that asks each host once, for one invocation of the consumer. A failure is kept too. */
export function cachedResolve(resolve: Resolve = transport.resolve): Resolve {
  const answers = new Map<string, Promise<string[]>>();
  return (host) => {
    const key = host.toLowerCase();
    let answer = answers.get(key);
    if (answer === undefined) {
      answer = resolve(host);
      answers.set(key, answer);
    }
    return answer;
  };
}

/** Why a destination was refused before any request. */
export type DestinationRefusal = "invalid_url" | "not_found" | "not_routable" | "lookup_failed";

/** A destination that may be sent to now, or why not, with words that never echo the URL. */
export type DestinationCheck = { ok: true; url: URL } | { ok: false; reason: DestinationRefusal; message: string };

/**
 * The URL rules, then the host's addresses: at least one, and every one globally routable. A lookup
 * that fails for any other reason than "no such name" is `lookup_failed`: the resolver couldn't say.
 */
export async function checkDestination(text: string, resolve: Resolve = transport.resolve): Promise<DestinationCheck> {
  const checked = checkWebhookUrl(text);
  if (!checked.ok) return { ok: false, reason: "invalid_url", message: checked.reason };
  let addresses: string[];
  try {
    addresses = await resolve(checked.url.hostname);
  } catch (error) {
    if (error instanceof ResolveError && (error.reason === "not_found" || error.reason === "no_address")) {
      return { ok: false, reason: "not_found", message: "The webhook URL is not allowed: its host name doesn't resolve to an address." };
    }
    return { ok: false, reason: "lookup_failed", message: "The webhook URL's host name couldn't be looked up just now. Try again in a moment." };
  }
  if (addresses.length === 0 || !addresses.every(isGloballyRoutable)) {
    return {
      ok: false,
      reason: "not_routable",
      message: "The webhook URL is not allowed: its host name resolves to a private or reserved address.",
    };
  }
  return { ok: true, url: checked.url };
}

/** Why a request failed. A refused destination counts as connection_refused. */
export type SendFailure = "timeout" | "connection_refused" | "tls_error" | "http_4xx" | "http_5xx";

/** What one request got: a 2xx with up to 4 KiB of its answer, or a failure, final or worth another try. */
export type SendOutcome =
  | { ok: true; status: number; body: string }
  | { ok: false; reason: SendFailure; final: boolean; status?: number; destination?: DestinationRefusal };

/** One webhook request: the body, the secrets to sign it with, and its IDs. */
export type WebhookRequest = {
  url: string;
  body: string;
  /** The current secret first, then a replaced one during its 10 minutes. */
  secrets: readonly string[];
  /** The same on every try of one delivery. */
  webhookId: string;
  subscriptionId: string;
};

/** Up to `limit` bytes of an answer, as text. The rest is never read. */
async function readUpTo(response: Response, limit: number): Promise<string> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = limit - size;
      chunks.push(value.byteLength > room ? value.subarray(0, room) : value);
      size += Math.min(value.byteLength, room);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** The reason a request threw: its time limit, TLS, or anything else as a refused connection. */
function failureOf(error: unknown): SendFailure {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  const message = error instanceof Error ? error.message : "";
  return /\b(tls|ssl|certificate)\b/i.test(message) ? "tls_error" : "connection_refused";
}

/**
 * Checks the destination, then sends one signed POST (Standard Webhooks v1 headers, plus
 * X-MCP-Subscription-Id), and sorts the answer as the contract's table does:
 * 2xx delivered; 410 and 413 final; 3xx (never followed) and other 4xx `http_4xx`; 5xx `http_5xx`;
 * Cloudflare's 525 and 526 `tls_error`; a time-out `timeout`; anything else `connection_refused`.
 */
export async function sendWebhook(request: WebhookRequest, resolve: Resolve = transport.resolve): Promise<SendOutcome> {
  const destination = await checkDestination(request.url, resolve);
  if (!destination.ok) return { ok: false, reason: "connection_refused", final: false, destination: destination.reason };
  const timestamp = Math.floor(Date.now() / 1000);
  const headers = {
    "Content-Type": "application/json",
    "webhook-id": request.webhookId,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": await signatureHeader(request.secrets, request.webhookId, timestamp, request.body),
    "X-MCP-Subscription-Id": request.subscriptionId,
  };
  let response: Response;
  try {
    response = await transport.fetch(destination.url.href, {
      method: "POST",
      headers,
      body: request.body,
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, reason: failureOf(error), final: false };
  }
  const { status } = response;
  let body: string;
  try {
    body = await readUpTo(response, MAX_ANSWER_BYTES);
  } catch (error) {
    return { ok: false, reason: failureOf(error), final: false, status };
  }
  if (status >= 200 && status < 300) return { ok: true, status, body };
  if (status === 410 || status === 413) return { ok: false, reason: "http_4xx", final: true, status };
  if (status === 525 || status === 526) return { ok: false, reason: "tls_error", final: false, status };
  if (status >= 500) return { ok: false, reason: "http_5xx", final: false, status };
  return { ok: false, reason: "http_4xx", final: false, status };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The verification handshake (contracts/event-delivery.md "The handshake"): a signed request with
 * `{"type":"verification","challenge":<nonce>}` and a `msg_verification_` webhook-id. Passed only by a
 * 2xx JSON answer whose `challenge` equals the nonce, compared in constant time. A redirect, or a wrong
 * or missing echo, is `challenge_failed`.
 */
export async function verifyEndpoint(url: string, secret: string, subscriptionId: string): Promise<{ ok: true } | { ok: false; reason: CallbackFailure }> {
  const challenge = newChallenge();
  const outcome = await sendWebhook({
    url,
    body: JSON.stringify({ type: "verification", challenge }),
    secrets: [secret],
    webhookId: newWebhookId("verification"),
    subscriptionId,
  });
  if (!outcome.ok) {
    if (outcome.status !== undefined && outcome.status >= 300 && outcome.status < 400) return { ok: false, reason: "challenge_failed" };
    return { ok: false, reason: outcome.reason };
  }
  let answer: unknown;
  try {
    answer = JSON.parse(outcome.body);
  } catch {
    return { ok: false, reason: "challenge_failed" };
  }
  if (!isObject(answer) || typeof answer.challenge !== "string" || !constantTimeEqual(answer.challenge, challenge)) {
    return { ok: false, reason: "challenge_failed" };
  }
  return { ok: true };
}
