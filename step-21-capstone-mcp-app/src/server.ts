import { McpServer } from "@modelcontextprotocol/server";
import { SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { env } from "cloudflare:workers";
import { plansPageUrl } from "./billing/links";
import { registerEventsExtension } from "./events/extension";
import { introduction } from "./introduction";
import { SKILL_BASE_URI } from "./skills/addresses";
import { skillSource } from "./skills/source";
import { registerTasksExtension } from "./tasks/extension";
import type { TenantContext } from "./tenant";
import { registerAddToDraft } from "./tools/add-to-draft";
import { registerAnswerBusinessQuestion } from "./tools/answer-business-question";
import { registerApproveReport } from "./tools/approve-report";
import { registerBulkImportOrders } from "./tools/bulk-import-orders";
import { registerGetImportStatus } from "./tools/get-import-status";
import { registerGetMyPlan } from "./tools/get-my-plan";
import { registerGetReportStatus } from "./tools/get-report-status";
import { registerClearDraft } from "./tools/clear-draft";
import { registerCompareDesigns } from "./tools/compare-designs";
import { registerCreateOrder } from "./tools/create-order";
import { registerDescribeSchema } from "./tools/describe-schema";
import { registerGetCompanySettings } from "./tools/get-company-settings";
import { registerGetSalesSummary } from "./tools/get-sales-summary";
import { registerShowSalesDashboard } from "./tools/show-sales-dashboard";
import { registerInviteMember } from "./tools/invite-member";
import { registerListCompanyMembers } from "./tools/list-company-members";
import { registerListRecentEvents } from "./tools/list-recent-events";
import { registerListMyCompanies } from "./tools/list-my-companies";
import { registerListOrders } from "./tools/list-orders";
import { registerOpenOrderForm } from "./tools/open-order-form";
import { registerRemoveMember } from "./tools/remove-member";
import { registerAddPolicyDocument } from "./tools/add-policy-document";
import { registerFindProducts } from "./tools/find-products";
import { registerGenerateSalesReport } from "./tools/generate-sales-report";
import { registerSearchSalesPolicy } from "./tools/search-sales-policy";
import { registerStartSalesReport } from "./tools/start-sales-report";
import { registerSubmitDraft } from "./tools/submit-draft";
import { registerUpdateCompanyPlaybook } from "./tools/update-company-playbook";
import { registerUpdateCompanySettings } from "./tools/update-company-settings";
import { registerUpgradePlan } from "./tools/upgrade-plan";
import { registerViewDraft } from "./tools/view-draft";
import { registerScreens } from "./widgets/resources";
import { auditEveryTool } from "./security/audit";
import { SERVER_VERSION } from "./version";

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
 *
 * Step 10 adds skills (src/skills/), served by the SDK's skills extension through skills/list,
 * skills/get and resources/read. The source is built here for this caller, so the skills it serves
 * are the caller's, and no address of a skill names a company. update_company_playbook lets an
 * admin change the company's playbook, which the company-playbook skill shows.
 *
 * Step 11 adds the draft order tools (add_to_draft, view_draft, clear_draft and submit_draft). Each
 * person's draft lives in their own Durable Object (src/state/), found from this context, so this
 * server still keeps nothing between requests.
 *
 * Step 12 adds bulk_import_orders, which saves an admin's CSV of past orders as an import and queues
 * its rows for this Worker's own queue consumer (src/imports/), and get_import_status, which shows
 * the caller's own imports. Each queue message carries this
 * context's envelope (company, person, request), never a role: the consumer reads the role again.
 *
 * Step 20 adds get_my_plan, for everyone, and upgrade_plan, for admins, where this deployment may link to
 * a payment (src/billing/links.ts). Every tool's cost is counted around it, not in it (src/billing/gate.ts).
 * It also adds the introduction an app reads before the tools (src/introduction.ts).
 */
export function createServer(ctx: TenantContext): McpServer {
  const showsPlans = plansPageUrl(env) !== null;
  const server = new McpServer(
    { name: "learn-mcp-step-21", version: SERVER_VERSION },
    {
      // Declare only what this server delivers. Step 07 had tools only, as steps 05 and 06 had: the notes,
      // their resources and their prompt went with step 04. Step 09 adds the screens as resources. Both
      // lists are fixed when the server starts, so neither announces changes. Step 10's skills
      // extension declares its own capability when it attaches, below, and so does step 14's Tasks
      // extension.
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
      },
      instructions: introduction(showsPlans),
    },
  );
  // Step 16: every tool below runs inside the call limit and leaves an audit row (src/security/audit.ts).
  auditEveryTool(server, ctx);
  registerListCompanyMembers(server, ctx);
  registerAnswerBusinessQuestion(server, ctx);
  registerDescribeSchema(server, ctx);
  registerCompareDesigns(server, ctx);
  registerListOrders(server, ctx);
  registerGetSalesSummary(server, ctx);
  // Step 19: the intent-driven dashboard, built from the parts the model chooses.
  registerShowSalesDashboard(server, ctx);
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
  // Step 10: the company playbook's admin tool.
  registerUpdateCompanyPlaybook(server, ctx);
  // Step 11: the draft order, kept in each person's own Durable Object between messages.
  registerAddToDraft(server, ctx);
  registerViewDraft(server, ctx);
  registerClearDraft(server, ctx);
  registerSubmitDraft(server, ctx);
  // Step 12: bulk order imports, written in the background by this Worker's own queue consumer, and
  // their status.
  registerBulkImportOrders(server, ctx);
  registerGetImportStatus(server, ctx);
  // Step 13: year-end sales reports, built by this Worker's own Workflow, then approved by an admin
  // and published, and their status.
  registerStartSalesReport(server, ctx);
  registerGetReportStatus(server, ctx);
  registerApproveReport(server, ctx);
  // Step 14: the same reports for a period of whole months, as an MCP task the client follows
  // (src/tasks/). Clients without Tasks keep the step 13 tools above.
  registerGenerateSalesReport(server, ctx);
  // Step 15: the company's recent events as a tool, for clients without the Events extension below
  // (specs/step-15-events/contracts/list-recent-events.md).
  registerListRecentEvents(server, ctx);
  // Step 20: the company's plan and usage, and the upgrade where this deployment may offer one.
  registerGetMyPlan(server, ctx);
  if (showsPlans) registerUpgradePlan(server, ctx);
  // Step 09: the screens the order, sales and order-form tools link to.
  registerScreens(server);
  // Step 10: the skills. Every answer is marked private with no lifetime: some depend on the
  // caller's company, so no shared cache may hand one company's answer to another, and an admin's
  // change shows from the next request.
  new SkillsExtension({
    source: skillSource(ctx),
    baseUri: SKILL_BASE_URI,
    cacheHint: { ttlMs: 0, cacheScope: "private" },
  }).attach(server);
  // Step 14: the Tasks extension, declared the same way, so server/discover lists both
  // (specs/step-14-tasks/contracts/tasks-extension.md).
  registerTasksExtension(server, ctx);
  // Step 15: the Events extension, declared the same way, so server/discover lists all three
  // (specs/step-15-events/contracts/events-extension.md).
  registerEventsExtension(server, ctx);
  return server;
}
