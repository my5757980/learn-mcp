import { McpServer } from "@modelcontextprotocol/server";
import type { NotesEvents } from "./events";
import { registerSummarizeNotes } from "./prompts/summarize-notes";
import { registerNoteResources } from "./resources/note-resources";
import { registerCreateNote } from "./tools/create-note";
import { registerDeleteNote } from "./tools/delete-note";
import { registerGetNote } from "./tools/get-note";
import { registerListNotes } from "./tools/list-notes";

/**
 * Builds a brand-new MCP server with this step's tools, note resources and prompt.
 *
 * createMcpHandler calls this once for every request, so each request gets its own server.
 * Nothing about one request (its arguments or its results) can leak into another, because
 * there is nothing shared between them. The notes themselves live in Workers KV, not here.
 *
 * `events` is how create_note and delete_note announce that the notes changed (src/events.ts).
 */
export function createServer(events: NotesEvents): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-03", version: "1.0.0" },
    {
      // Declare only what this server delivers. The SDK would otherwise say every list can
      // change, and a client listening on a subscriptions/listen stream is only told about lists
      // the server declared. The tools and the prompt are fixed when the server starts, so their
      // lists never change. The resource list changes whenever a note is saved or deleted.
      capabilities: {
        tools: { listChanged: false },
        prompts: { listChanged: false },
        resources: { listChanged: true },
      },
    },
  );
  registerCreateNote(server, events);
  registerListNotes(server);
  registerGetNote(server);
  registerDeleteNote(server, events);
  registerNoteResources(server);
  registerSummarizeNotes(server);
  return server;
}
