/// <reference types="@cloudflare/vitest-plugin/types" />
import type { Client } from "@modelcontextprotocol/client";
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { type Send, connectClient } from "./helpers/mcp-client";
import { call, clearNotes, createNote, pause } from "./helpers/notes";

// List-changed notifications (FR-007, SC-004). A listening client opens a subscriptions/listen
// stream, and a second client saves and deletes notes. Both reach the same Worker module, so
// they share the one MCP handler whose notify controls the tools use.
//
// Why these clients call the Worker's fetch directly, not through exports.default.fetch like the
// other tests: through exports.default.fetch, every request runs as its own request, and the
// Vitest plugin refused to let the save's request write the notification into the listening
// request's stream ("Cannot perform I/O on behalf of a different request"). `npm run dev` does
// deliver it across separate HTTP requests: the curl demo in NOTES.md shows both notifications
// arriving. Calling fetch directly keeps all of a test's requests in one request, so these tests
// check the wiring in src/index.ts and the tools, while the curl demo checks real HTTP.
const ctx = createExecutionContext();
// A Worker's fetch is typed for requests from the internet, which carry Cloudflare's `cf` details.
// The copy below only changes that type; a test request has no `cf` details.
const direct: Send = (request) =>
  worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx);

/** Clients and subscriptions opened by a test, closed after it, so no stream outlives its test. */
const opened: { close(): Promise<void> }[] = [];

async function open(): Promise<Client> {
  const client = await connectClient("modern", direct);
  opened.push(client);
  return client;
}

/** Starts counting notifications/resources/list_changed on a client. */
function countListChanged(client: Client): { count: number } {
  const seen = { count: 0 };
  client.setNotificationHandler("notifications/resources/list_changed", () => {
    seen.count += 1;
  });
  return seen;
}

/** Waits until `done()` is true or `ms` pass, checking every 20 ms. Returns whether it came true. */
async function waitFor(done: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (!done() && Date.now() < deadline) await pause(20);
  return done();
}

/** A listening client with a stream open for the resource list. */
async function listener(): Promise<{ seen: { count: number }; close(): Promise<void> }> {
  const client = await open();
  const seen = countListChanged(client);
  const subscription = await client.listen({ resourcesListChanged: true });
  opened.push(subscription);
  return { seen, close: () => subscription.close() };
}

beforeEach(async () => {
  await clearNotes();
});

afterEach(async () => {
  // Subscriptions first, then their clients.
  for (const item of opened.reverse()) await item.close().catch(() => {});
  opened.length = 0;
});

describe("subscriptions/listen", () => {
  it("honors a request for the resource list", async () => {
    const client = await open();
    const subscription = await client.listen({ resourcesListChanged: true });
    opened.push(subscription);
    expect(subscription.honoredFilter).toEqual({ resourcesListChanged: true });
  });

  it("honors only the resource list when all three lists are asked for", async () => {
    // The tool and prompt lists never change, and the server says so in its capabilities.
    const client = await open();
    const subscription = await client.listen({
      toolsListChanged: true,
      promptsListChanged: true,
      resourcesListChanged: true,
    });
    opened.push(subscription);
    expect(subscription.honoredFilter).toEqual({ resourcesListChanged: true });
  });
});

describe("notifications/resources/list_changed", () => {
  it("arrives within 2 s after a save, and again after a delete", async () => {
    const { seen } = await listener();
    const writer = await open();

    const note = await createNote(writer, { account: "Karachi Foods", text: "Visited the warehouse", kind: "visit" });
    expect(await waitFor(() => seen.count >= 1, 2000)).toBe(true);

    const removed = await call(writer, "delete_note", { id: note.id });
    expect(removed.isError).toBe(false);
    expect(await waitFor(() => seen.count >= 2, 2000)).toBe(true);
    expect(seen.count).toBe(2);
  });

  it("does not arrive when nothing changed: a refused save or a delete of an unknown note", async () => {
    const { seen } = await listener();
    const writer = await open();

    const refused = await call(writer, "create_note", { account: "Karachi Foods", text: "" });
    expect(refused.isError).toBe(true);
    const unknown = await call(writer, "delete_note", { id: "note_0000000000000000" });
    expect(unknown.isError).toBe(true);

    expect(await waitFor(() => seen.count > 0, 500)).toBe(false);
  });

  it("never holds up a tool: saving still works after the listener closes", async () => {
    const { seen, close } = await listener();
    await close();
    const writer = await open();
    const note = await createNote(writer, { account: "Lahore Traders", text: "Meeting moved to Monday", kind: "meeting" });
    expect(note.id).toMatch(/^note_[0-9a-z]{16}$/);
    expect(await waitFor(() => seen.count > 0, 500)).toBe(false);
  });
});
