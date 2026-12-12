import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";
import type { Send } from "./mcp-client";
import { RESOURCE } from "./oauth-flow";
import { defaultToken } from "./seed";

// Step 14: a small raw client for the Tasks extension (specs/step-14-tasks/research.md R14). The SDK
// client refuses a task handle (`resultType: "task"`), so task calls are sent by hand: the 2026-07-28
// headers and the `_meta` envelope, with its keys from the SDK's own constants. The SDK client stays
// for everything else. test/tasks/tasks-client.test.ts checks that this client's tools/list gives the
// same tools as the SDK client's, so its headers and envelope are right.

const VERSION = "2026-07-28";
const TASKS = "io.modelcontextprotocol/tasks";

/** The methods whose Mcp-Name header mirrors a field of the params, as the SDK's table says. */
const NAME_FIELD: Record<string, string> = {
  "tools/call": "name",
  "tasks/get": "taskId",
  "tasks/update": "taskId",
  "tasks/cancel": "taskId",
};

/** The default: the Worker's own fetch handler, as the SDK test client uses. */
const toWorker: Send = (request) => exports.default.fetch(request);

export interface TasksClientOptions {
  /** The access token to send. Without one, the default test person's token is used. */
  token?: string;
  /** How requests reach the Worker, as for connectClient. */
  send?: Send;
  /** Leave the Tasks extension out of every request's declaration. */
  withoutTasks?: boolean;
  /** Leave form elicitation out of every request's declaration. */
  withoutForms?: boolean;
}

export interface RequestOptions {
  /** The Mcp-Name header: the params' name or taskId by default; null sends none. */
  name?: string | null;
  /** Send the Mcp-Name header in its `=?base64?…?=` form. */
  base64Name?: boolean;
  /** This request's declared client capabilities, in place of the client's. */
  capabilities?: Record<string, unknown>;
}

/** What one request got back. */
export interface RpcAnswer {
  /** The HTTP status. */
  status: number;
  /** The JSON-RPC result, when the request succeeded. */
  result?: Record<string, unknown>;
  /** The JSON-RPC error, when it failed. */
  error?: { code: number; message: string; data?: unknown };
  /** The body as it came, for a failing test's message. */
  raw: string;
}

/** The raw client's calls. */
export interface TasksClient {
  /** Builds a request without sending it, for a test that changes it first. */
  build(method: string, params: Record<string, unknown>, options?: RequestOptions): Request;
  /** Sends one request and reads its answer, JSON or an event stream. */
  request(method: string, params: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  callTool(name: string, args?: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  listTools(): Promise<RpcAnswer>;
  getTask(taskId: string, options?: RequestOptions): Promise<RpcAnswer>;
  updateTask(taskId: string, inputResponses: Record<string, unknown>, options?: RequestOptions): Promise<RpcAnswer>;
  cancelTask(taskId: string, options?: RequestOptions): Promise<RpcAnswer>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The `=?base64?…?=` form of a header value. */
export function base64Header(value: string): string {
  const bytes = new TextEncoder().encode(value);
  return `=?base64?${btoa(String.fromCharCode(...bytes))}?=`;
}

/** The JSON-RPC messages of a body: one JSON message or a list, or an event stream's data lines. */
function messagesOf(contentType: string, text: string): unknown[] {
  if (text.trim() === "") return [];
  if (contentType.includes("text/event-stream")) {
    const messages: unknown[] = [];
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data !== "") messages.push(JSON.parse(data));
    }
    return messages;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

/** A raw 2026-07-28 client for the Tasks extension's calls. */
export async function tasksClient(options: TasksClientOptions = {}): Promise<TasksClient> {
  const token = options.token ?? (await defaultToken());
  const send = options.send ?? toWorker;
  const declared: Record<string, unknown> = {
    ...(options.withoutTasks === true ? {} : { extensions: { [TASKS]: {} } }),
    ...(options.withoutForms === true ? {} : { elicitation: { form: {} } }),
  };
  let nextId = 1;

  function build(method: string, params: Record<string, unknown>, request: RequestOptions = {}): Request {
    const id = nextId++;
    const meta = {
      [PROTOCOL_VERSION_META_KEY]: VERSION,
      [CLIENT_INFO_META_KEY]: { name: "step-16-tasks-tests", version: "1.0.0" },
      [CLIENT_CAPABILITIES_META_KEY]: request.capabilities ?? declared,
    };
    const field = NAME_FIELD[method];
    const fromParams = field === undefined ? undefined : params[field];
    const name = request.name === undefined ? (typeof fromParams === "string" ? fromParams : null) : request.name;
    const headers = new Headers({
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": method,
      Authorization: `Bearer ${token}`,
      // Every real HTTP client sends Host, and the MCP handler checks it on localhost.
      Host: new URL(RESOURCE).host,
    });
    if (name !== null) headers.set("Mcp-Name", request.base64Name === true ? base64Header(name) : name);
    const body = { jsonrpc: "2.0", id, method, params: { ...params, _meta: meta } };
    return new Request(RESOURCE, { method: "POST", headers, body: JSON.stringify(body) });
  }

  async function request(method: string, params: Record<string, unknown>, options: RequestOptions = {}): Promise<RpcAnswer> {
    const built = build(method, params, options);
    const id = (JSON.parse(await built.clone().text()) as { id: number }).id;
    const response = await send(built);
    const raw = await response.text();
    const messages = messagesOf(response.headers.get("content-type") ?? "", raw).filter(isObject);
    const answer = messages.find((message) => message.id === id) ?? messages.find((message) => "error" in message);
    const result = answer !== undefined && isObject(answer.result) ? answer.result : undefined;
    const error = answer !== undefined && isObject(answer.error) ? (answer.error as RpcAnswer["error"]) : undefined;
    return { status: response.status, ...(result === undefined ? {} : { result }), ...(error === undefined ? {} : { error }), raw };
  }

  return {
    build,
    request,
    callTool: (name, args = {}, options) => request("tools/call", { name, arguments: args }, options),
    listTools: () => request("tools/list", {}),
    getTask: (taskId, options) => request("tasks/get", { taskId }, options),
    updateTask: (taskId, inputResponses, options) => request("tasks/update", { taskId, inputResponses }, options),
    cancelTask: (taskId, options) => request("tasks/cancel", { taskId }, options),
  };
}
