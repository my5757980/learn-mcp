import { McpServer } from "@modelcontextprotocol/server";
import { registerSummarizeNotes } from "./prompts/summarize-notes";
import { registerNoteResources } from "./resources/note-resources";
import type { Identity } from "./tenant";
import { registerCreateNote } from "./tools/create-note";
import { registerDeleteNote } from "./tools/delete-note";
import { registerGetNote } from "./tools/get-note";
import { registerListCompanyMembers } from "./tools/list-company-members";
import { registerListNotes } from "./tools/list-notes";

/**
 * Builds a brand-new MCP server with this step's tools, note resources and prompt, for one caller.
 *
 * createMcpHandler calls this once for every request, so each request gets its own server.
 * Nothing about one request (its arguments, its results or its caller) can leak into another,
 * because there is nothing shared between them. The notes themselves live in Workers KV, not here.
 *
 * `identity` is the caller the /mcp guard verified (src/auth/mcp-guard.ts). Every tool and
 * resource acts only on that person's notes in that company, and none of them takes a company or
 * user as input. list_company_members reads that company's member list, for admins only.
 */
export function createServer(identity: Identity): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-04", version: "1.0.0" },
    {
      // Declare only what this server delivers. The SDK would otherwise say every list can
      // change, and a client listening on a subscriptions/listen stream is only told about lists
      // the server declared. The tools and the prompt are fixed when the server starts. The
      // resource list does change when a note is saved or deleted, but the SDK sends that hint to
      // every open listener, from every company, so it isn't announced (research R16). Clients
      // see the change the next time they list.
      capabilities: {
        tools: { listChanged: false },
        prompts: { listChanged: false },
        resources: { listChanged: false },
      },
    },
  );
  registerCreateNote(server, identity);
  registerListNotes(server, identity);
  registerGetNote(server, identity);
  registerDeleteNote(server, identity);
  registerListCompanyMembers(server, identity);
  registerNoteResources(server, identity);
  registerSummarizeNotes(server);
  return server;
}
