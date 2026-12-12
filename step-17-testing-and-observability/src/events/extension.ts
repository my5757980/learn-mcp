// Step 15: the MCP Events extension (specs/step-15-events/contracts/events-extension.md; research R1
// to R4). The server declares it, as it declares the Tasks extension, so server/discover lists it.
// events/list gives the two event types, events/stream (push) is never offered, events/poll reads
// the company's events (src/events/poll.ts), and events/subscribe and events/unsubscribe keep the
// caller's webhook subscriptions in their own UserState object (src/events/subscribe.ts).
//
// Each method takes any params and checks them itself (src/events/request.ts). The Mcp-Name header is
// checked before the MCP handler (src/events/gate.ts), because the SDK checks it only for its own
// methods. Every method needs a signed-in member or admin of the token's company: the /mcp guard
// refuses anyone else first.
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { userState } from "../state/user-state-client";
import type { TenantContext } from "../tenant";
import { eventList } from "./catalog";
import { pushUnsupported } from "./errors";
import { EVENTS_EXTENSION } from "./names";
import { pollEvents } from "./poll";
import { AnyParams, eventsLog } from "./request";
import { type SubscriptionStore, subscribeEvents, unsubscribeEvents } from "./subscribe";

/** One entry of events/list. The SDK adds `resultType: "complete"` to the result. */
const EventTypeSchema = z.object({
  name: z.string(),
  title: z.string(),
  description: z.string(),
  delivery: z.array(z.string()),
  inputSchema: z.record(z.string(), z.unknown()),
  payloadSchema: z.record(z.string(), z.unknown()),
});
const ListResult = z.object({ events: z.array(EventTypeSchema) });

/** events/poll's result, as src/events/poll.ts builds it. */
const PollResultSchema = z.object({
  events: z.array(z.object({ eventId: z.string(), name: z.string(), timestamp: z.string(), data: z.record(z.string(), z.unknown()) })),
  cursor: z.string(),
  truncated: z.boolean(),
  hasMore: z.boolean(),
  nextPollMs: z.number(),
});

/** events/subscribe's result. The secret is never in it. */
const SubscribeResultSchema = z.object({ id: z.string(), refreshBefore: z.string(), cursor: z.string(), truncated: z.boolean() });

/** events/unsubscribe's result: empty. */
const EmptyResult = z.object({});

/** Declares the Events extension, and serves its methods, on a server that hasn't connected yet. */
export function registerEventsExtension(server: McpServer, ctx: TenantContext): void {
  server.server.registerCapabilities({ extensions: { [EVENTS_EXTENSION]: {} } });
  // One page, the same for every caller: a cursor is ignored.
  server.server.setRequestHandler("events/list", { params: AnyParams, result: ListResult }, () => eventList());
  server.server.setRequestHandler("events/stream", { params: AnyParams }, () => {
    eventsLog(ctx, "events/stream", { outcome: "unsupported" });
    throw pushUnsupported();
  });
  server.server.setRequestHandler("events/poll", { params: AnyParams, result: PollResultSchema }, (params) => pollEvents(ctx, env, params));
  // The caller's own object, named from the verified token (src/state/user-state-client.ts), never
  // from params: no call can reach another person's subscriptions.
  const store = (): SubscriptionStore => userState(ctx);
  server.server.setRequestHandler("events/subscribe", { params: AnyParams, result: SubscribeResultSchema }, (params) =>
    subscribeEvents(ctx, env, params, store()),
  );
  server.server.setRequestHandler("events/unsubscribe", { params: AnyParams, result: EmptyResult }, (params) =>
    unsubscribeEvents(ctx, params, store()),
  );
}
