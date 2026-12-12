// The params of events/poll, events/subscribe and events/unsubscribe, the subscription ID and the
// granted lifetime (specs/step-15-events/contracts/events-extension.md; research R9, R11; FR-017,
// FR-018, FR-020; plan.md "Changed while building"). Pure.
import { describe, expect, it } from "vitest";
import {
  PollParams,
  SubscribeParams,
  UnsubscribeParams,
  grantedTtlMs,
  subscriptionId,
} from "../../src/events/subscription";

const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const URL_TEXT = "https://hooks.example.com/mcp";
const SUBSCRIBE = {
  name: "order.created",
  arguments: {},
  delivery: { mode: "webhook", url: URL_TEXT, secret: SECRET },
  cursor: null,
};
const UNSUBSCRIBE = { name: "order.created", arguments: {}, delivery: { url: URL_TEXT } };
const POLL = { name: "order.created", arguments: {}, cursor: null };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("the params", () => {
  it("accept the contract's examples", () => {
    expect(SubscribeParams.safeParse(SUBSCRIBE).success).toBe(true);
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, cursor: "abc", maxAgeMs: 300000, ttlMs: HOUR }).success).toBe(true);
    expect(UnsubscribeParams.safeParse(UNSUBSCRIBE).success).toBe(true);
    expect(PollParams.safeParse(POLL).success).toBe(true);
    expect(PollParams.safeParse({ ...POLL, cursor: "abc", maxAgeMs: 0, maxEvents: 100 }).success).toBe(true);
  });

  it("take an absent cursor as null, and absent arguments as {}", () => {
    const { cursor: _c, arguments: _a, ...bare } = POLL;
    expect(PollParams.parse(bare)).toMatchObject({ cursor: null, arguments: {} });
    const { cursor: _s, ...noCursor } = SUBSCRIBE;
    expect(SubscribeParams.parse(noCursor)).toMatchObject({ cursor: null });
  });

  it("allow the request's _meta, which the protocol may carry", () => {
    expect(PollParams.safeParse({ ...POLL, _meta: { progressToken: 1 } }).success).toBe(true);
  });

  it.each([
    ["org_id", { org_id: "acme-traders" }],
    ["user_id", { user_id: "u_1" }],
    ["an unknown key", { filter: "big" }],
  ])("refuse %s in any of the three", (_name, extra) => {
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, ...extra }).success).toBe(false);
    expect(UnsubscribeParams.safeParse({ ...UNSUBSCRIBE, ...extra }).success).toBe(false);
    expect(PollParams.safeParse({ ...POLL, ...extra }).success).toBe(false);
  });

  it.each([
    ["a filter", { customer_id: 1 }],
    ["a company", { org_id: "acme-traders" }],
    ["a list", []],
    ["text", "all"],
    ["null", null],
  ])("refuse arguments that aren't {}: %s", (_name, args) => {
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, arguments: args }).success).toBe(false);
    expect(UnsubscribeParams.safeParse({ ...UNSUBSCRIBE, arguments: args }).success).toBe(false);
    expect(PollParams.safeParse({ ...POLL, arguments: args }).success).toBe(false);
  });

  it("refuse a name that isn't text, while an unknown name passes on to NotFound", () => {
    expect(PollParams.safeParse({ ...POLL, name: 42 }).success).toBe(false);
    expect(PollParams.safeParse({ ...POLL, name: "invoice.paid" }).success).toBe(true);
  });

  it("allow only the webhook mode, a URL and a secret in subscribe's delivery", () => {
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, delivery: { ...SUBSCRIBE.delivery, mode: "push" } }).success).toBe(false);
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, delivery: { url: URL_TEXT, secret: SECRET } }).success).toBe(false);
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, delivery: { ...SUBSCRIBE.delivery, headers: {} } }).success).toBe(false);
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, delivery: { mode: "webhook", url: URL_TEXT } }).success).toBe(false);
  });

  it("allow only a URL, and the webhook mode, in unsubscribe's delivery", () => {
    expect(UnsubscribeParams.safeParse({ ...UNSUBSCRIBE, delivery: { mode: "webhook", url: URL_TEXT } }).success).toBe(true);
    expect(UnsubscribeParams.safeParse({ ...UNSUBSCRIBE, delivery: { url: URL_TEXT, secret: SECRET } }).success).toBe(false);
    expect(UnsubscribeParams.safeParse({ ...UNSUBSCRIBE, delivery: {} }).success).toBe(false);
  });

  it("refuse a cursor over 200 characters", () => {
    expect(PollParams.safeParse({ ...POLL, cursor: "a".repeat(200) }).success).toBe(true);
    expect(PollParams.safeParse({ ...POLL, cursor: "a".repeat(201) }).success).toBe(false);
    expect(SubscribeParams.safeParse({ ...SUBSCRIBE, cursor: "a".repeat(201) }).success).toBe(false);
  });

  it("take maxEvents from 1 to 100, and maxAgeMs from 0", () => {
    for (const maxEvents of [0, 101, 1.5]) expect(PollParams.safeParse({ ...POLL, maxEvents }).success).toBe(false);
    expect(PollParams.safeParse({ ...POLL, maxAgeMs: -1 }).success).toBe(false);
  });

  it("take ttlMs as an integer or null, never refusing it for its size", () => {
    for (const ttlMs of [1, 1000, 59_999, HOUR, 365 * DAY, null]) {
      expect(SubscribeParams.safeParse({ ...SUBSCRIBE, ttlMs }).success, String(ttlMs)).toBe(true);
    }
    for (const ttlMs of [1.5, "3600000", {}]) expect(SubscribeParams.safeParse({ ...SUBSCRIBE, ttlMs }).success).toBe(false);
  });
});

describe("the subscription ID", () => {
  const key = { orgId: "acme-traders", userId: "u_1", url: URL_TEXT, name: "order.created", arguments: {} };

  it("is sub_ and 32 hex characters", async () => {
    expect(await subscriptionId(key)).toMatch(/^sub_[0-9a-f]{32}$/);
  });

  it("is the same for the same key", async () => {
    expect(await subscriptionId(key)).toBe(await subscriptionId({ ...key }));
  });

  it.each([
    ["the company", { orgId: "saffron-retail" }],
    ["the person", { userId: "u_2" }],
    ["the URL", { url: "https://hooks.example.com/other" }],
    ["the event", { name: "sales.threshold_reached" }],
    ["the arguments", { arguments: { x: 1 } }],
  ])("differs when %s differs", async (_name, change) => {
    expect(await subscriptionId({ ...key, ...change })).not.toBe(await subscriptionId(key));
  });

  it("can't be made equal by moving text between the parts", async () => {
    const a = await subscriptionId({ ...key, orgId: "acme", userId: "traders:u_1" });
    const b = await subscriptionId({ ...key, orgId: "acme:traders", userId: "u_1" });
    expect(a).not.toBe(b);
  });

  it("doesn't depend on the order of the arguments' keys", async () => {
    expect(await subscriptionId({ ...key, arguments: { a: 1, b: 2 } })).toBe(await subscriptionId({ ...key, arguments: { b: 2, a: 1 } }));
  });
});

describe("the granted lifetime (refreshBefore)", () => {
  it("is 24 hours when ttlMs is absent", () => {
    expect(grantedTtlMs(undefined)).toBe(DAY);
  });

  it("is the suggestion between 60 seconds and 7 days", () => {
    expect(grantedTtlMs(MINUTE)).toBe(MINUTE);
    expect(grantedTtlMs(3 * HOUR)).toBe(3 * HOUR);
    expect(grantedTtlMs(7 * DAY)).toBe(7 * DAY);
  });

  it("clamps a short suggestion up to 60 seconds, as the extension allows a server", () => {
    for (const ttlMs of [1000, 0, -5]) expect(grantedTtlMs(ttlMs)).toBe(MINUTE);
  });

  it("clamps a long suggestion down to 7 days", () => {
    expect(grantedTtlMs(30 * DAY)).toBe(7 * DAY);
  });

  it("gives null (no expiry) 7 days: a finite grant, never null", () => {
    expect(grantedTtlMs(null)).toBe(7 * DAY);
  });
});
