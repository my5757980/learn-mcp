/// <reference types="@cloudflare/vitest-plugin/types" />
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { type Send, connectClient } from "./helpers/mcp-client";
import { createNote, pause } from "./helpers/notes";
import { defaultToken } from "./helpers/seed";

// The list-changed hint is dropped (FR-014, research R16). The SDK sends it to every open listening
// stream, with no way to aim it at one company, so after sign-in it would tell listeners from
// other companies that someone changed notes. The server now declares that no list announces
// changes, and sends nothing when a note is saved.
//
// Why these clients call the Worker's fetch directly, as step 03's notification tests did: through
// exports.default.fetch, every request runs as its own request, and a save could never write into
// another request's stream anyway. Calling fetch directly keeps the listener and the save in one
// request, so a notification, if the code still sent one, would arrive.
const ctx = createExecutionContext();
const direct: Send = (request) =>
  worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx);

const opened: { close(): Promise<void> }[] = [];

afterEach(async () => {
  for (const item of opened.reverse()) await item.close().catch(() => {});
  opened.length = 0;
});

describe("list-changed notifications", () => {
  it("are not declared for any list", async () => {
    const client = await connectClient("modern", { token: await defaultToken(), send: direct });
    opened.push(client);
    const capabilities = client.getServerCapabilities();
    expect(capabilities?.resources?.listChanged).toBe(false);
    expect(capabilities?.tools?.listChanged).toBe(false);
    expect(capabilities?.prompts?.listChanged).toBe(false);
  });

  it("are not sent to a listening client when a note is saved", async () => {
    const token = await defaultToken();
    const listener = await connectClient("modern", { token, send: direct });
    opened.push(listener);
    let seen = 0;
    listener.setNotificationHandler("notifications/resources/list_changed", () => {
      seen += 1;
    });
    const subscription = await listener.listen({ resourcesListChanged: true });
    opened.push(subscription);
    // The server honors only what it declared, and it declared nothing.
    expect(subscription.honoredFilter.resourcesListChanged).not.toBe(true);

    const writer = await connectClient("modern", { token, send: direct });
    opened.push(writer);
    await createNote(writer, { account: "Karachi Foods", text: "Visited the warehouse", kind: "visit" });

    const deadline = Date.now() + 2000;
    while (seen === 0 && Date.now() < deadline) await pause(20);
    expect(seen).toBe(0);
  });
});
