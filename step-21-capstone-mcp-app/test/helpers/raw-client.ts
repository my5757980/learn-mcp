import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";
import { RESOURCE } from "./oauth-flow";

// A small client that sends MCP 2026-07-28 requests exactly as a test writes them. The SDK's client (mcp-client.ts)
// answers or hides what a few tests are about: the form that a confirmed tool asks for, the HTTP status and headers of
// a refusal, and the request's own headers. Everything else uses the SDK's client.

const VERSION = "2026-07-28";

/** What one request got back. */
export interface RawAnswer {
  /** The HTTP status. */
  status: number;
  headers: Headers;
  /** The JSON-RPC result, when the request succeeded. */
  result: Record<string, unknown> | undefined;
  /** The JSON-RPC error, when it failed. */
  error: { code: number; message: string } | undefined;
  /** The body as it came, for a failing test's message. */
  raw: string;
}

export interface RawClient {
  /** Builds a request without sending it, for a test that changes it first. */
  build(method: string, params?: Record<string, unknown>): Request;
  /** Sends one request and reads its answer. */
  request(method: string, params?: Record<string, unknown>): Promise<RawAnswer>;
  /** Calls a tool. `more` is the rest of a retry: `inputResponses` and `requestState`. */
  callTool(name: string, args?: Record<string, unknown>, more?: Record<string, unknown>): Promise<RawAnswer>;
}

/** A raw client with this access token. It says that it can show forms, as claude.ai does. */
export function rawClient(token: string): RawClient {
  let nextId = 1;

  function build(method: string, params: Record<string, unknown> = {}): Request {
    const meta = {
      [PROTOCOL_VERSION_META_KEY]: VERSION,
      [CLIENT_INFO_META_KEY]: { name: "step-21-raw-tests", version: "1.0.0" },
      [CLIENT_CAPABILITIES_META_KEY]: { elicitation: { form: {} } },
    };
    const headers = new Headers({
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": method,
      Authorization: `Bearer ${token}`,
      // Every real HTTP client sends Host, and the MCP handler checks it on localhost.
      Host: new URL(RESOURCE).host,
    });
    if (typeof params.name === "string") headers.set("Mcp-Name", params.name);
    const body = { jsonrpc: "2.0", id: nextId++, method, params: { ...params, _meta: meta } };
    return new Request(RESOURCE, { method: "POST", headers, body: JSON.stringify(body) });
  }

  async function request(method: string, params: Record<string, unknown> = {}): Promise<RawAnswer> {
    const response = await exports.default.fetch(build(method, params));
    const raw = await response.text();
    const message = messageIn(raw);
    return {
      status: response.status,
      headers: response.headers,
      result: message?.result as RawAnswer["result"],
      error: message?.error as RawAnswer["error"],
      raw,
    };
  }

  return {
    build,
    request,
    callTool: (name, args = {}, more = {}) => request("tools/call", { name, arguments: args, ...more }),
  };
}

/** The JSON-RPC answer in a body: the body itself, or the last data line of an event stream. */
function messageIn(body: string): Record<string, unknown> | undefined {
  const data = body.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5));
  try {
    return JSON.parse(data.at(-1) ?? body) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** The text of a tool's answer, every block of it. */
export function textOf(answer: RawAnswer): string {
  const content = (answer.result?.content ?? []) as { text?: string }[];
  return content.map((block) => block.text ?? "").join("\n");
}
