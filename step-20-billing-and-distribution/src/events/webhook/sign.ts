// Standard Webhooks signing, as the Events extension profiles it (specs/step-15-events/research.md R11;
// contracts/event-delivery.md "The webhook request"). The client gives the secret; the server never
// makes one, logs one or returns one. WebCrypto only.

/** whsec_, then standard base64 (padding optional), which must decode to 24 to 64 bytes. */
const SECRET_FORM = /^whsec_([A-Za-z0-9+/]+={0,2})$/;
const MIN_SECRET_BYTES = 24;
const MAX_SECRET_BYTES = 64;

/** The secret's key bytes, or null when it isn't a Standard Webhooks symmetric secret. */
export function secretBytes(secret: unknown): Uint8Array | null {
  if (typeof secret !== "string") return null;
  const match = SECRET_FORM.exec(secret);
  if (match === null) return null;
  const encoded = match[1];
  // A length of 1 more than a multiple of 4 is never base64; atob would refuse it too.
  if (encoded.replace(/=+$/, "").length % 4 === 1) return null;
  let decoded: string;
  try {
    decoded = atob(encoded);
  } catch {
    return null;
  }
  if (decoded.length < MIN_SECRET_BYTES || decoded.length > MAX_SECRET_BYTES) return null;
  return Uint8Array.from(decoded, (c) => c.charCodeAt(0));
}

/** Whether a value is a secret the extension accepts. Anything else is InvalidParams. */
export function isValidSecret(secret: unknown): boolean {
  return secretBytes(secret) !== null;
}

/** Standard base64 of bytes. */
function base64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/**
 * One signature: `v1,` and the base64 HMAC-SHA256, under the secret's bytes, of
 * `<webhook-id>.<webhook-timestamp>.<body>` as UTF-8.
 */
export async function signWebhook(secret: string, webhookId: string, timestamp: number, body: string): Promise<string> {
  const keyBytes = secretBytes(secret);
  if (keyBytes === null) throw new Error("The webhook secret is not valid.");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = new TextEncoder().encode(`${webhookId}.${timestamp}.${body}`);
  return `v1,${base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, signed)))}`;
}

/**
 * The webhook-signature header: one signature per secret, space-separated. Two only during a
 * rotation, the new secret first (plan.md "Changed while building").
 */
export async function signatureHeader(secrets: readonly string[], webhookId: string, timestamp: number, body: string): Promise<string> {
  const signatures = await Promise.all(secrets.map((secret) => signWebhook(secret, webhookId, timestamp, body)));
  return signatures.join(" ");
}

/** base64url without padding: letters, digits, _ and -, safe in a header. */
function base64url(bytes: Uint8Array): string {
  return base64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/**
 * A new webhook-id: msg_ and 24 random bytes, or msg_<type>_ and the bytes for a control envelope.
 * Made once per delivery and kept for its retries; never derived from an event's ID.
 */
export function newWebhookId(type?: string): string {
  const random = base64url(crypto.getRandomValues(new Uint8Array(24)));
  return type === undefined ? `msg_${random}` : `msg_${type}_${random}`;
}

/** A fresh challenge for the handshake: 32 random bytes, base64url. */
export function newChallenge(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Whether two texts are equal, in time that doesn't depend on where they differ: every byte is
 * compared, and a difference in length counts without stopping early.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let i = 0; i < length; i++) difference |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return difference === 0;
}
