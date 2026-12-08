import { McpServer } from "@modelcontextprotocol/server";
import type { TenantContext } from "./tenant";
import { registerAnswerBusinessQuestion } from "./tools/answer-business-question";
import { registerCompareDesigns } from "./tools/compare-designs";
import { registerCreateOrder } from "./tools/create-order";
import { registerDescribeSchema } from "./tools/describe-schema";
import { registerGetCompanySettings } from "./tools/get-company-settings";
import { registerGetSalesSummary } from "./tools/get-sales-summary";
import { registerInviteMember } from "./tools/invite-member";
import { registerListCompanyMembers } from "./tools/list-company-members";
import { registerListMyCompanies } from "./tools/list-my-companies";
import { registerListOrders } from "./tools/list-orders";
import { registerOpenOrderForm } from "./tools/open-order-form";
import { registerRemoveMember } from "./tools/remove-member";
import { registerAddPolicyDocument } from "./tools/add-policy-document";
import { registerFindProducts } from "./tools/find-products";
import { registerSearchSalesPolicy } from "./tools/search-sales-policy";
import { registerUpdateCompanySettings } from "./tools/update-company-settings";
import { registerScreens } from "./widgets/resources";

/**
 * Builds a brand-new MCP server with this step's tools, for one caller.
 *
 * createMcpHandler calls this once for every request, so each request gets its own server.
 * Nothing about one request (its arguments, its results or its caller) can leak into another,
 * because there is nothing shared between them. The sales data lives in Neon Postgres, not here.
 *
 * `ctx` is the tenant context the /mcp guard built for this request (src/auth/mcp-guard.ts): the
 * company, the person, their role, the company's tier and the request ID. Every sales tool reads or
 * writes only that company's rows, in that company's database, through the router
 * (src/tenancy/router.ts), and no tool takes a company, a user, a price or query text as input.
 * list_company_members reads that company's member list, for admins only. get_company_settings
 * shows the company's settings to any member, and update_company_settings lets an admin change them.
 * list_my_companies shows any member their companies; invite_member and remove_member let an admin
 * add and remove people, in that company only (src/tenancy/members.ts).
 *
 * Step 09 adds the three screens as ui:// resources (src/widgets/resources.ts). They are the same
 * for every caller and hold no data, so serving them needs no company at all.
 */
export function createServer(ctx: TenantContext): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-09", version: "1.0.0" },
    {
      // Declare only what this server delivers. Step 07 had tools only, as steps 05 and 06 had: the notes,
      // their resources and their prompt went with step 04. Step 09 adds the screens as resources. Both
      // lists are fixed when the server starts, so neither announces changes.
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
      },
    },
  );
  registerListCompanyMembers(server, ctx);
  registerAnswerBusinessQuestion(server, ctx);
  registerDescribeSchema(server, ctx);
  registerCompareDesigns(server, ctx);
  registerListOrders(server, ctx);
  registerGetSalesSummary(server, ctx);
  registerCreateOrder(server, ctx);
  // Step 09: the order form's tool; the form records the order through create_order.
  registerOpenOrderForm(server, ctx);
  registerGetCompanySettings(server, ctx);
  // Step 08: search by meaning, and adding policy documents.
  registerSearchSalesPolicy(server, ctx);
  registerFindProducts(server, ctx);
  registerAddPolicyDocument(server, ctx);
  registerUpdateCompanySettings(server, ctx);
  registerListMyCompanies(server, ctx);
  registerInviteMember(server, ctx);
  registerRemoveMember(server, ctx);
  // Step 09: the screens the order, sales and order-form tools link to.
  registerScreens(server);
  return server;
}
