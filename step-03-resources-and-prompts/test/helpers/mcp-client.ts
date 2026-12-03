import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";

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

/**
 * Connects a real MCP SDK v2 client to this Worker, inside the same Workers runtime as the tests.
 *
 * Nothing goes over the network: the transport's fetch calls the Worker's own fetch handler.
 * A real client is used on purpose. It sends exactly the headers and the per-request `_meta`
 * envelope that MCP 2026-07-28 requires, which a hand-written request could easily get wrong.
 * `send` changes how requests reach the Worker; test/notifications.test.ts says why it needs to.
 */
export async function connectClient(era: Era = "modern", send: Send = toWorker): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL("http://example.com/mcp"), {
    fetch: (url, init) => send(new Request(url, init)),
  });
  const client = new Client(
    { name: "step-03-tests", version: "1.0.0" },
    // The SDK client defaults to the 2025 sequence, so the modern era is pinned explicitly.
    { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" } },
  );
  await client.connect(transport);
  return client;
}
