import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// Created once, when the Worker loads, and reused for every request. That is safe because the
// handler holds no request data: it only checks the request and calls createServer() to get a
// fresh McpServer for each one.
//
// Why not create one McpServer here and share it? One Worker serves many requests at the same
// time, and an McpServer can be connected to only one request's transport at a time (the SDK
// refuses a second connection until the first is closed). A shared server would make concurrent
// callers fail or wait, and any state it held would be visible to the next caller. A fresh
// server per request rules both out; test/persistence.test.ts proves it with 20 concurrent saves.
//
// Why createServer gets a small notifier: after a save or a delete, the tools call
// notesChanged(), which asks this handler to tell its listeners (clients holding a
// subscriptions/listen stream) that the resource list changed. The closure runs only when a
// tool calls it, holds no request data, and reaches only this handler's listeners in this
// running copy of the Worker (src/events.ts says why that is fine).
const handler = createMcpHandler(() =>
  createServer({ notesChanged: () => handler.notify.resourcesChanged() }),
);

export default {
  fetch(request, env, ctx) {
    // createMcpHandler serves only /mcp (its default route) and answers 404 everywhere else.
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
