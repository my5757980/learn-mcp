/// <reference types="@cloudflare/vitest-plugin/types" />
import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { eventList } from "../../src/events/catalog";
import { EVENTS_EXTENSION, ORDER_CREATED, THRESHOLD_REACHED } from "../../src/events/names";
import { SERVER_VERSION } from "../../src/version";
import { type EventsClient, eventsClient } from "../helpers/events-client";
import { connectClient } from "../helpers/mcp-client";
import { defaultToken, seedPerson } from "../helpers/seed";

// The Events extension's declaration, events/list and events/stream (specs/step-15-events/contracts/
// events-extension.md), and the Mcp-Name header the extension asks for, through the Worker with a raw
// 2026-07-28 client. The SDK checks Mcp-Name only for its own methods (tools/call, prompts/get,
// resources/read and tasks/*), so src/events/gate.ts checks it for events/poll, events/stream,
// events/subscribe and events/unsubscribe (plan.md "Changed while building").

let client: EventsClient;
beforeAll(async () => {
  client = await eventsClient();
});

describe("the Events extension", () => {
  it("is declared in server/discover, with nothing in it", async () => {
    const sdk = await connectClient("modern", { token: await defaultToken() });
    try {
      expect(sdk.getServerCapabilities()?.extensions?.[EVENTS_EXTENSION]).toEqual({});
    } finally {
      await sdk.close();
    }
  });

  /** A result without the _meta the SDK adds to every 2026-07-28 result: the server's name and version. */
  const withoutMeta = (result: Record<string, unknown> | undefined) => {
    const { _meta, ...rest } = result ?? {};
    // Step 19: the release's own version, so a release bump (1.0.1, then 1.1.0) can't break this test.
    expect(_meta).toEqual({ "io.modelcontextprotocol/serverInfo": { name: "learn-mcp-step-20", version: SERVER_VERSION } });
    return rest;
  };

  it("lists the two event types, offered by poll and by webhook, with no Mcp-Name header needed", async () => {
    const answer = await client.list();
    expect(answer.status, answer.raw).toBe(200);
    expect(withoutMeta(answer.result)).toEqual({ resultType: "complete", ...eventList() });
    const names = (answer.result?.events as { name: string; delivery: string[] }[]).map((type) => [type.name, type.delivery]);
    expect(names).toEqual([
      [ORDER_CREATED, ["poll", "webhook"]],
      [THRESHOLD_REACHED, ["poll", "webhook"]],
    ]);
  });

  it("gives every company the same list, which holds no company data", async () => {
    const other = await seedPerson({ userId: "events_ext_other", orgId: "events-ext-other" });
    const theirs = await (await eventsClient({ token: other.token })).list();
    const ours = await client.list();
    expect(theirs.result).toEqual(ours.result);
  });

  it("ignores a cursor on events/list: there is one page", async () => {
    const answer = await client.request("events/list", { cursor: "anything" });
    expect(withoutMeta(answer.result)).toEqual({ resultType: "complete", ...eventList() });
  });

  it("never offers push: events/stream gives -32026 naming the delivery mode", async () => {
    const answer = await client.stream({ name: ORDER_CREATED, arguments: {} });
    expect(answer.error).toEqual({ code: -32026, message: expect.any(String), data: { feature: "deliveryMode", value: "push" } });
  });

  it("gives -32023 for a poll of an event that doesn't exist, without echoing its name", async () => {
    const answer = await client.poll({ name: "order.deleted", arguments: {}, cursor: null });
    expect(answer.error).toEqual({ code: -32023, message: expect.any(String), data: { kind: "event" } });
    expect(answer.error?.message).not.toContain("order.deleted");
  });
});

describe("the Mcp-Name header on the events methods", () => {
  const named: [string, Record<string, unknown>][] = [
    ["events/poll", { name: ORDER_CREATED, arguments: {}, cursor: null }],
    ["events/stream", { name: ORDER_CREATED, arguments: {} }],
    ["events/subscribe", { name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: "https://hooks.example.com/a", secret: "x" } }],
    ["events/unsubscribe", { name: ORDER_CREATED, arguments: {}, delivery: { url: "https://hooks.example.com/a" } }],
  ];

  it("is required: without it each method gets HTTP 400 and -32020", async () => {
    for (const [method, params] of named) {
      const answer = await client.request(method, params, { name: null });
      expect(answer.status, method).toBe(400);
      expect(answer.error?.code, method).toBe(-32020);
    }
  });

  it("must name the event in params.name", async () => {
    for (const [method, params] of named) {
      const answer = await client.request(method, params, { name: THRESHOLD_REACHED });
      expect(answer.status, method).toBe(400);
      expect(answer.error?.code, method).toBe(-32020);
    }
  });

  it("may come in its base64 form", async () => {
    const answer = await client.stream({ name: ORDER_CREATED, arguments: {} }, { base64Name: true });
    expect(answer.error?.code).toBe(-32026);
  });

  it("refuses a base64 form that doesn't decode", async () => {
    const answer = await client.stream({ name: ORDER_CREATED, arguments: {} }, { name: "=?base64?%%%?=" });
    expect(answer.status).toBe(400);
    expect(answer.error?.code).toBe(-32020);
  });

  it("is checked by the SDK's own rule when Mcp-Method names another method", async () => {
    const request = client.build("events/list", {});
    request.headers.set("Mcp-Method", "tools/list");
    const response = await exports.default.fetch(request);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error?: { code?: number } }).error?.code).toBe(-32020);
  });
});
