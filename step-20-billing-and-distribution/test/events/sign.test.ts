// Standard Webhooks signing, as the Events extension profiles it (specs/step-15-events/research.md
// R11; contracts/event-delivery.md "The webhook request"). Pure: WebCrypto only.
import { describe, expect, it } from "vitest";
import { constantTimeEqual, isValidSecret, newWebhookId, signatureHeader, signWebhook } from "../../src/events/webhook/sign";

// The known-answer test of the Standard Webhooks JavaScript library ("sign function works" in
// standard-webhooks/standard-webhooks, libraries/javascript/src/webhook.test.ts, blob 0ff9467e on
// main), fetched on 2026-12-11 for this test, not written from memory.
const VECTOR = {
  secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
  webhookId: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  timestamp: 1614265330,
  body: '{"test": 2432232314}',
  signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
};

/** A whsec_ secret of `size` bytes. */
function secretOf(size: number, fill = 7): string {
  return `whsec_${btoa(String.fromCharCode(...new Uint8Array(size).fill(fill)))}`;
}

/** An HMAC computed here with WebCrypto alone, apart from the module under test. */
async function independentHmac(secret: string, signed: string): Promise<string> {
  const keyBytes = Uint8Array.from(atob(secret.slice("whsec_".length)), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed)));
  return btoa(String.fromCharCode(...mac));
}

describe("a webhook secret", () => {
  it("is accepted as whsec_ and the base64 of 24 to 64 bytes", () => {
    expect(isValidSecret(VECTOR.secret)).toBe(true);
    for (const size of [24, 25, 32, 63, 64]) expect(isValidSecret(secretOf(size)), String(size)).toBe(true);
  });

  it("is accepted without base64 padding", () => {
    expect(isValidSecret(secretOf(25).replace(/=+$/, ""))).toBe(true);
  });

  it.each([
    ["23 bytes", secretOf(23)],
    ["65 bytes", secretOf(65)],
    ["no bytes", "whsec_"],
    ["no prefix", VECTOR.secret.slice("whsec_".length)],
    ["another prefix", VECTOR.secret.replace("whsec_", "whsk_")],
    ["a prefix in capitals", VECTOR.secret.replace("whsec_", "WHSEC_")],
    ["characters base64 doesn't have", "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLa!!"],
    ["base64url characters", "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLa-_"],
    ["a space inside", "whsec_MfKQ9r8GKYqrTwjU PD8ILPZIo2LaLaSw"],
    ["a line break at the end", `${VECTOR.secret}\n`],
    ["one character too many for base64", `${VECTOR.secret}A`],
  ])("is refused with %s", (_name, secret) => {
    expect(isValidSecret(secret)).toBe(false);
  });

  it.each([[undefined], [null], [42], [{ secret: VECTOR.secret }]])("is refused when it isn't text (%s)", (secret) => {
    expect(isValidSecret(secret)).toBe(false);
  });
});

describe("a webhook signature", () => {
  it("matches the Standard Webhooks library's known answer", async () => {
    expect(await signWebhook(VECTOR.secret, VECTOR.webhookId, VECTOR.timestamp, VECTOR.body)).toBe(VECTOR.signature);
  });

  it("is v1, then the base64 HMAC-SHA256 of id.timestamp.body under the secret's bytes", async () => {
    const secret = secretOf(32, 9);
    const body = JSON.stringify({ eventId: "e", name: "order.created", timestamp: "2026-12-11T09:30:00.000Z", data: { total: "1.00" } });
    const signed = await signWebhook(secret, "msg_abc", 1765445400, body);
    expect(signed).toBe(`v1,${await independentHmac(secret, `msg_abc.1765445400.${body}`)}`);
  });

  it("changes with the id, the timestamp, the body and the secret", async () => {
    const base = await signWebhook(VECTOR.secret, VECTOR.webhookId, VECTOR.timestamp, VECTOR.body);
    expect(await signWebhook(VECTOR.secret, "msg_other", VECTOR.timestamp, VECTOR.body)).not.toBe(base);
    expect(await signWebhook(VECTOR.secret, VECTOR.webhookId, VECTOR.timestamp + 1, VECTOR.body)).not.toBe(base);
    expect(await signWebhook(VECTOR.secret, VECTOR.webhookId, VECTOR.timestamp, `${VECTOR.body} `)).not.toBe(base);
    expect(await signWebhook(secretOf(24), VECTOR.webhookId, VECTOR.timestamp, VECTOR.body)).not.toBe(base);
  });

  it("signs the body's UTF-8 bytes", async () => {
    const body = '{"customer_name":"Café 🍵"}';
    expect(await signWebhook(VECTOR.secret, "msg_x", 1, body)).toBe(`v1,${await independentHmac(VECTOR.secret, `msg_x.1.${body}`)}`);
  });
});

describe("the signature header", () => {
  it("carries one signature for one secret", async () => {
    expect(await signatureHeader([VECTOR.secret], VECTOR.webhookId, VECTOR.timestamp, VECTOR.body)).toBe(VECTOR.signature);
  });

  it("carries one signature per secret, space-separated, during a rotation", async () => {
    const old = secretOf(32, 1);
    const header = await signatureHeader([VECTOR.secret, old], VECTOR.webhookId, VECTOR.timestamp, VECTOR.body);
    expect(header).toBe(`${VECTOR.signature} ${await signWebhook(old, VECTOR.webhookId, VECTOR.timestamp, VECTOR.body)}`);
    expect(header.split(" ")).toHaveLength(2);
  });
});

describe("a webhook-id", () => {
  it("is msg_ and base64url: only letters, digits, _ and -", () => {
    const id = newWebhookId();
    expect(id).toMatch(/^msg_[A-Za-z0-9_-]{32}$/);
  });

  it("names a control envelope's type: msg_<type>_<random>", () => {
    expect(newWebhookId("verification")).toMatch(/^msg_verification_[A-Za-z0-9_-]{32}$/);
  });

  it("is new on every call", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newWebhookId()));
    expect(ids.size).toBe(50);
  });
});

describe("the constant-time compare", () => {
  it("is true only for the same text", () => {
    expect(constantTimeEqual("nonce-123", "nonce-123")).toBe(true);
    expect(constantTimeEqual("nonce-123", "nonce-124")).toBe(false);
    expect(constantTimeEqual("nonce-123", "Nonce-123")).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
  });

  it("is false for text of another length, including a prefix", () => {
    expect(constantTimeEqual("nonce-123", "nonce-12")).toBe(false);
    expect(constantTimeEqual("nonce", "nonce-123")).toBe(false);
    expect(constantTimeEqual("", "x")).toBe(false);
  });

  it("compares characters beyond ASCII by their bytes", () => {
    expect(constantTimeEqual("café", "café")).toBe(true);
    expect(constantTimeEqual("café", "cafe")).toBe(false);
  });
});
