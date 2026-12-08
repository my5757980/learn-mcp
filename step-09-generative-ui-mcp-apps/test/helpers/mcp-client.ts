import { type ClientCapabilities, Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";
import { RESOURCE } from "./oauth-flow";
import { defaultToken } from "./seed";

/**
 * Which protocol era the test client speaks:
 * - "modern": MCP 2026-07-28 (no initialize, a `_meta` envelope on every request)
 * - "legacy": the stateless 2025 sequence that many deployed clients still use
 */
export type Era = "modern" | "legacy";

/** How the client's requests reach the Worker. */
export type Send = (request: Request) => Promise<Response>;

/** The default: the Worker's own fetch handler, through the runtime, as its own request. */
const toWorker: Send = (request) => exports.default.fetch(request);

export interface ConnectClientOptions {
  /** The access token to send. Without one, the default test person's token is used. */
  token?: string;
  /** How requests reach the Worker; test/capabilities.test.ts says why it changes this. */
  send?: Send;
  /** Step 09: what the client says it supports, such as the MCP Apps extension. Nothing by default. */
  capabilities?: ClientCapabilities;
}

/**
 * Connects a real MCP SDK v2 client to this Worker's /mcp, inside the same Workers runtime as the
 * tests, sending `Authorization: Bearer <token>` on every request.
 *
 * Nothing goes over the network: the transport's fetch calls the Worker's own fetch handler.
 * A real client is used on purpose. It sends exactly the headers and the per-request `_meta`
 * envelope that MCP 2026-07-28 requires, which a hand-written request could easily get wrong.
 */
export async function connectClient(era: Era = "modern", options: ConnectClientOptions = {}): Promise<Client> {
  const token = options.token ?? (await defaultToken());
  const send = options.send ?? toWorker;
  const transport = new StreamableHTTPClientTransport(new URL(RESOURCE), {
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      // Every real HTTP client sends Host, and the MCP handler checks it on localhost.
      headers.set("Host", new URL(url).host);
      return send(new Request(url, { ...init, headers }));
    },
  });
  const client = new Client(
    { name: "step-09-tests", version: "1.0.0" },
    // The SDK client defaults to the 2025 sequence, so the modern era is pinned explicitly.
    {
      versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" },
      ...(options.capabilities === undefined ? {} : { capabilities: options.capabilities }),
    },
  );
  await client.connect(transport);
  return client;
}

/** What a tool call returned, in the shape the tests need. */
export interface ToolCall {
  isError: boolean;
  /** The text of the first content block: what clients that read only text see. */
  text: string;
  structured: Record<string, unknown> | undefined;
}

/** Calls a tool through the real MCP client and returns its result. */
export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCall> {
  const result = await client.callTool({ name, arguments: args });
  const first = result.content[0];
  return {
    isError: result.isError === true,
    text: first?.type === "text" ? first.text : "",
    structured: result.structuredContent as Record<string, unknown> | undefined,
  };
}

/** Waits a few milliseconds, so the next request carries a later timestamp. */
export function pause(ms = 3): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
