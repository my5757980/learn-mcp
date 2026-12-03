import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note";
import { registerDeleteNote } from "./tools/delete-note";
import { registerGetNote } from "./tools/get-note";
import { registerListNotes } from "./tools/list-notes";

/**
 * Builds a brand-new MCP server with this step's tools.
 *
 * createMcpHandler calls this once for every request, so each request gets its own server.
 * Nothing about one request (its arguments or its results) can leak into another, because
 * there is nothing shared between them. The notes themselves live in Workers KV, not here.
 */
export function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-02", version: "1.0.0" });
  registerCreateNote(server);
  registerListNotes(server);
  registerGetNote(server);
  registerDeleteNote(server);
  return server;
}
