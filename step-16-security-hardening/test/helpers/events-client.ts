import { EVENTS_EXTENSION } from "../../src/events/names";
import { type RequestOptions, type RpcAnswer, type TasksClientOptions, tasksClient } from "./tasks-client";

// Step 15: a small raw client for the Events extension (specs/step-15-events/tasks.md T021). The SDK
// client has no Events support, so events/* calls are sent by hand, on top of step 14's raw client: the
// 2026-07-28 headers and `_meta` envelope, a made-up person's token, and the Mcp-Name header the
// extension asks for on events/poll, events/stream, events/subscribe and events/unsubscribe (its
// "Streamable HTTP: Routing Headers"). Each request declares the Events extension, as a client MAY.
// Tools and server/discover keep using the SDK client.

/** The methods whose Mcp-Name header mirrors params.name. events/list has none. */
const NAMED = new Set(["events/poll", "events/stream", "events/subscribe", "events/unsubscribe"]);

/** What every request declares: the Events extension. */
const DECLARED = { extensions: { [EVENTS_EXTENSION]: {} } };

export type { RpcAnswer };

/** The raw client's calls. Each gives back the HTTP status and the JSON-RPC result or error. */
export interface EventsClient {
  /** Builds a request without sending it, for a test that changes it first. */
  build(method: string, params: Record<string, unknown>, options?: RequestOptions): Request;
  /** Sends any method, for a test of the protocol's edges. */
  request(method: string, params: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  list(): Promise<RpcAnswer>;
  poll(params: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  subscribe(params: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  unsubscribe(params: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  stream(params: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  callTool(name: string, args?: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
}

/** The options of one request: the Events declaration, and the Mcp-Name header from params.name. */
function withHeaders(method: string, params: Record<string, unknown>, options: RequestOptions = {}): RequestOptions {
  const name = NAMED.has(method) && typeof params.name === "string" ? params.name : null;
  return { capabilities: DECLARED, ...(NAMED.has(method) ? { name } : {}), ...options };
}

/** A raw 2026-07-28 client for the Events extension's calls, as one made-up person. */
export async function eventsClient(options: Omit<TasksClientOptions, "withoutTasks" | "withoutForms"> = {}): Promise<EventsClient> {
  const raw = await tasksClient(options);
  const request = (method: string, params: Record<string, unknown>, requestOptions?: RequestOptions) =>
    raw.request(method, params, withHeaders(method, params, requestOptions));
  return {
    build: (method, params, requestOptions) => raw.build(method, params, withHeaders(method, params, requestOptions)),
    request,
    list: () => request("events/list", {}),
    poll: (params, requestOptions) => request("events/poll", params, requestOptions),
    subscribe: (params, requestOptions) => request("events/subscribe", params, requestOptions),
    unsubscribe: (params, requestOptions) => request("events/unsubscribe", params, requestOptions),
    stream: (params, requestOptions) => request("events/stream", params, requestOptions),
    // A tool call declares what step 14's raw client declares (Tasks and forms), as a real client would.
    callTool: (name, args = {}, requestOptions) => raw.callTool(name, args, requestOptions),
  };
}
