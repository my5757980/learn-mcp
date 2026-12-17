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
  /** How requests reach the Worker; workerWith (worker-with.ts) sends them to one with other bindings. */
  send?: Send;
  /** What the client says it supports, such as forms or the MCP Apps extension. Nothing by default. */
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
    { name: "step-21-tests", version: "1.0.0" },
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
  /** The text of the first content block: the answer itself. */
  text: string;
  /** The text of every content block: the answer, then a note or what to call next. */
  texts: string[];
  structured: Record<string, unknown> | undefined;
}

/**
 * The sealed confirmation in a first call's answer to a client without forms (src/security/confirm.ts), or undefined
 * when the answer asks for none.
 */
export function confirmationIn(answer: ToolCall): string | undefined {
  if (!answer.isError) return undefined;
  const sealed = /confirmation set to ("v1\.[^"]+")/.exec(answer.texts.join("\n"))?.[1];
  return sealed === undefined ? undefined : (JSON.parse(sealed) as string);
}

/**
 * Calls a tool through the real MCP client and returns its result. The first call of a tool that needs a confirmation
 * only asks for it, so this confirms at once with a second call, as a person who agreed would. The confirmation itself
 * is tested with callOnce (test/security/confirm.test.ts).
 */
export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCall> {
  const first = await callOnce(client, name, args);
  const confirmation = confirmationIn(first);
  return confirmation === undefined ? first : callOnce(client, name, { ...args, confirmation });
}

/** Calls a tool once, with no confirmation added: what a client that sends exactly `args` gets. */
export async function callOnce(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCall> {
  const result = await client.callTool({ name, arguments: args });
  const texts = result.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
  return {
    isError: result.isError === true,
    text: texts[0] ?? "",
    texts,
    structured: result.structuredContent as Record<string, unknown> | undefined,
  };
}

/** Waits a few milliseconds, so the next request carries a later timestamp. */
export function pause(ms = 3): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
