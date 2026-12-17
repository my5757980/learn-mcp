/// <reference types="@cloudflare/vitest-plugin/types" />
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { type Send, connectClient } from "./helpers/mcp-client";
import { defaultToken, seedPerson } from "./helpers/seed";

// Step 07 declared tools only, as steps 05 and 06 did. Step 09 adds the three screens as resources
// (contracts/mcp-tools.md). Both lists are fixed when the server starts, so neither announces changes.
// Step 10 adds the Skills over MCP extension, which the SDK's SkillsExtension declares when it
// attaches (specs/step-10-skills-over-mcp/contracts/mcp-skills.md). Step 14 adds the Tasks extension
// (specs/step-14-tasks/contracts/tasks-extension.md), declared the same way, beside it. Step 15 adds the
// Events extension (specs/step-15-events/contracts/events-extension.md), declared the same way again.
// Step 04 dropped the list-changed hint for a second reason that still holds: the SDK sends it to
// every open listening stream, with no way to aim it at one company (step 04 research R16).
//
// The listener calls the Worker's fetch directly, as step 04's test did, so that its stream and
// its requests share one request.
const ctx = createExecutionContext();
const direct: Send = (request) =>
  worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx);

const opened: { close(): Promise<void> }[] = [];

/** Every tool on the server, sorted: the same list for every member and admin. */
const ALL_TOOLS = [
  "add_policy_document",
  "add_to_draft",
  "answer_business_question",
  "approve_report",
  "bulk_import_orders",
  "clear_draft",
  "compare_designs",
  "create_order",
  "describe_schema",
  "find_products",
  "generate_sales_report",
  "get_company_settings",
  "get_import_status",
  "get_my_plan",
  "get_report_status",
  "get_sales_summary",
  "invite_member",
  "list_company_members",
  "list_my_companies",
  "list_orders",
  "list_recent_events",
  "open_order_form",
  "remove_member",
  "search_sales_policy",
  "show_sales_dashboard",
  "start_sales_report",
  "submit_draft",
  "update_company_playbook",
  "update_company_settings",
  "upgrade_plan",
  "view_draft",
];

afterEach(async () => {
  for (const item of opened.reverse()) await item.close().catch(() => {});
  opened.length = 0;
});

describe("server capabilities", () => {
  it("declare tools, the screens' resources and the skills extension, with no list-changed announcements", async () => {
    const client = await connectClient("modern", { token: await defaultToken(), send: direct });
    opened.push(client);
    const capabilities = client.getServerCapabilities();
    expect(capabilities?.tools?.listChanged).toBe(false);
    expect(capabilities?.resources?.listChanged).toBe(false);
    expect(capabilities?.resources?.subscribe).not.toBe(true);
    expect(capabilities?.prompts).toBeUndefined();
    // Step 10: skills are served, with no directory reads, because each skill is one file.
    expect(capabilities?.extensions?.["io.modelcontextprotocol/skills"]).toEqual({});
  });

  it("declare the Tasks extension beside the skills extension and the screens' resources (step 14)", async () => {
    const client = await connectClient("modern", { token: await defaultToken(), send: direct });
    opened.push(client);
    const capabilities = client.getServerCapabilities();
    expect(capabilities?.extensions?.["io.modelcontextprotocol/tasks"]).toEqual({});
    expect(capabilities?.extensions?.["io.modelcontextprotocol/skills"]).toEqual({});
    expect(capabilities?.resources?.listChanged).toBe(false);
    expect(capabilities?.tools?.listChanged).toBe(false);
  });

  it("declare the Events extension beside the Tasks and skills extensions (step 15)", async () => {
    const client = await connectClient("modern", { token: await defaultToken(), send: direct });
    opened.push(client);
    const capabilities = client.getServerCapabilities();
    expect(capabilities?.extensions?.["io.modelcontextprotocol/events"]).toEqual({});
    expect(capabilities?.extensions?.["io.modelcontextprotocol/tasks"]).toEqual({});
    expect(capabilities?.extensions?.["io.modelcontextprotocol/skills"]).toEqual({});
    // Events are offered by poll and webhook only: nothing announces them as a resource or a prompt.
    expect(capabilities?.resources?.subscribe).not.toBe(true);
    expect(capabilities?.prompts).toBeUndefined();
  });

  it.each(["modern", "legacy"] as const)("list the sales tools to every member, not only admins (%s era)", async (era) => {
    // FR-022: any member may ask the business questions, list orders, get summaries and record orders.
    const { token } = await seedPerson({ userId: `cap_member_${era}`, orgId: "fixture-a", role: "member" });
    const client = await connectClient(era, { token, send: direct });
    opened.push(client);
    const { tools } = await client.listTools();
    // Every tool, to every member: the six sales tools, get_company_settings and list_my_companies are
    // for everyone, and list_company_members, update_company_settings, invite_member and remove_member
    // refuse anyone but an admin when called, as does step 08's add_policy_document (test/roles.test.ts,
    // test/company-settings.test.ts, test/members.test.ts). Step 09's open_order_form is for everyone.
    // Step 10's update_company_playbook is listed to everyone and refuses anyone but an admin
    // (test/update-company-playbook.test.ts). Step 11's four draft tools are for everyone. Step 12's
    // bulk_import_orders is listed to everyone and refuses anyone but an admin (test/bulk-import-orders.test.ts).
    expect(tools.map((listed) => listed.name).sort()).toEqual(ALL_TOOLS);
  });

  it("list the same tools to an admin, the draft tools included (step 11)", async () => {
    const { token } = await seedPerson({ userId: "cap_admin", orgId: "fixture-a", role: "admin" });
    const client = await connectClient("modern", { token, send: direct });
    opened.push(client);
    const { tools } = await client.listTools();
    expect(tools.map((listed) => listed.name).sort()).toEqual(ALL_TOOLS);
  });

  it.each(["modern", "legacy"] as const)("come with an introduction that says whose plans these are (%s era, step 20)", async (era) => {
    const client = await connectClient(era, { token: await defaultToken(), send: direct });
    opened.push(client);
    const introduction = client.getInstructions() ?? "";
    expect(introduction).toMatch(/^Stockroom is a company's own sales system/);
    expect(introduction).toContain("separate from the chat app's own plan");
    expect(introduction).toContain("get_my_plan");
    // Short enough for an app that reads only the first 512 characters, and no advertisement.
    expect(introduction.length).toBeLessThanOrEqual(512);
    expect(introduction).not.toMatch(/upgrade|bigger|\$|https?:/i);
  });

  it("honor no list-changed subscription, since none is declared", async () => {
    const client = await connectClient("modern", { token: await defaultToken(), send: direct });
    opened.push(client);
    const subscription = await client.listen({ toolsListChanged: true, resourcesListChanged: true });
    opened.push(subscription);
    // The server honors only what it declared, and it declared nothing.
    expect(subscription.honoredFilter.toolsListChanged).not.toBe(true);
    expect(subscription.honoredFilter.resourcesListChanged).not.toBe(true);
  });
});
