import { McpServer } from "@modelcontextprotocol/server";
import type { Identity } from "./tenant";
import { registerAnswerBusinessQuestion } from "./tools/answer-business-question";
import { registerCompareDesigns } from "./tools/compare-designs";
import { registerDescribeSchema } from "./tools/describe-schema";
import { registerListCompanyMembers } from "./tools/list-company-members";

/**
 * Builds a brand-new MCP server with this step's tools, for one caller.
 *
 * createMcpHandler calls this once for every request, so each request gets its own server.
 * Nothing about one request (its arguments, its results or its caller) can leak into another,
 * because there is nothing shared between them. The sales data lives in Neon Postgres, not here.
 *
 * `identity` is the caller the /mcp guard verified (src/auth/mcp-guard.ts). Every sales tool reads
 * only that company's rows, and no tool takes a company, a user or query text as input.
 * list_company_members reads that company's member list, for admins only.
 */
export function createServer(identity: Identity): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-05", version: "1.0.0" },
    {
      // Declare only what this server delivers. Step 05 has tools only: the notes, their
      // resources and their prompt went with step 04. The tool list is fixed when the server
      // starts, so it never announces changes.
      capabilities: {
        tools: { listChanged: false },
      },
    },
  );
  registerListCompanyMembers(server, identity);
  registerAnswerBusinessQuestion(server, identity);
  registerDescribeSchema(server, identity);
  registerCompareDesigns(server, identity);
  return server;
}
