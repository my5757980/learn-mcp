import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import dashboardSet from "../../evals/dashboard-intents.json";
import planSet from "../../evals/plan-intents.json";
import evalSet from "../../evals/tool-choice.json";
import type { EvalPrompt } from "../../evals/tool-choice-score";
import { connectClient } from "../helpers/mcp-client";
import { newSharedCompany, personIn } from "../helpers/tenancy";

// The tool-choice eval set (evals/tool-choice.json; spec.md US3, FR-003) checked against the server's
// own tools/list, so a renamed tool, a changed argument or a moved widget fails here first, not in a
// paid eval run. Step 20's plan set (evals/plan-intents.json) has the same shape and the same checks.

const prompts = evalSet.prompts as EvalPrompt[];
const planPrompts = planSet.prompts as EvalPrompt[];

/** The parts of a listed tool this test reads. */
interface ListedTool {
  name: string;
  inputSchema: { properties?: Record<string, { type?: string; enum?: unknown[]; pattern?: string }> };
  annotations?: { readOnlyHint?: boolean };
  _meta?: { ui?: { resourceUri?: string } };
}

let client: Client;
let tools: Map<string, ListedTool>;

beforeAll(async () => {
  const company = await newSharedCompany();
  const manager = await personIn(company.orgId, "admin");
  client = await connectClient("modern", { token: manager.token });
  tools = new Map(((await client.listTools()).tools as unknown as ListedTool[]).map((tool) => [tool.name, tool]));
});

afterAll(async () => {
  await client?.close().catch(() => {});
});

/** The screen's name in a widget URI such as ui://stockroom/orders-table-14872dcc3f9b.html. */
function screenOf(uri: string | undefined): string | null {
  return uri === undefined ? null : (/^ui:\/\/stockroom\/(.+)-[0-9a-f]{12}\.html$/.exec(uri)?.[1] ?? uri);
}

describe("the eval set", () => {
  it("has 30 prompts with their own IDs, 15 from the manager and 15 from staff", () => {
    expect(prompts).toHaveLength(30);
    expect(new Set(prompts.map((prompt) => prompt.id)).size).toBe(30);
    expect(prompts.filter((prompt) => prompt.asker === "manager")).toHaveLength(15);
    expect(prompts.filter((prompt) => prompt.asker === "staff")).toHaveLength(15);
    for (const prompt of prompts) expect(prompt.prompt.trim().length, prompt.id).toBeGreaterThan(10);
  });

  it("comes with a plan set of 10 prompts, 5 from each asker, of which two must not call a plan tool (step 20)", () => {
    expect(planPrompts).toHaveLength(10);
    expect(new Set(planPrompts.map((prompt) => prompt.id)).size).toBe(10);
    expect(planPrompts.filter((prompt) => prompt.asker === "manager")).toHaveLength(5);
    expect(planPrompts.filter((prompt) => !["get_my_plan", "upgrade_plan"].includes(prompt.tool))).toHaveLength(2);
    for (const prompt of planPrompts) expect(prompt.prompt.trim().length, prompt.id).toBeGreaterThan(10);
  });

  it("names only tools the server lists, and with the dashboard and plan sets reaches every one of them", () => {
    for (const prompt of [...prompts, ...planPrompts]) expect(tools.has(prompt.tool), `${prompt.id}: ${prompt.tool}`).toBe(true);
    // Steps 19 and 20: show_sales_dashboard and the plan tools are reached by sets of their own, so this
    // set stays step 17's, and the release gate still compares it with the same baseline.
    const reached = new Set([...prompts, ...dashboardSet.prompts, ...planPrompts].map((prompt) => prompt.tool));
    expect([...tools.keys()].filter((name) => !reached.has(name))).toEqual([]);
  });

  it("gives each expected argument a name, type, choice and pattern the tool's schema accepts", () => {
    for (const prompt of [...prompts, ...planPrompts]) {
      const properties = tools.get(prompt.tool)?.inputSchema.properties ?? {};
      for (const [key, value] of Object.entries(prompt.arguments)) {
        const property = properties[key];
        expect(property, `${prompt.id}: ${key}`).toBeDefined();
        if (property?.type === "integer") expect(Number.isInteger(value), `${prompt.id}: ${key}`).toBe(true);
        if (property?.type === "string") expect(typeof value, `${prompt.id}: ${key}`).toBe("string");
        if (property?.type === "array") expect(Array.isArray(value), `${prompt.id}: ${key}`).toBe(true);
        if (property?.enum) expect(property.enum, `${prompt.id}: ${key}`).toContain(value);
        if (property?.pattern) expect(String(value), `${prompt.id}: ${key}`).toMatch(new RegExp(property.pattern, "u"));
      }
    }
  });

  it("has each tool's real widget and read-only flag", () => {
    for (const prompt of [...prompts, ...planPrompts]) {
      const tool = tools.get(prompt.tool);
      expect(screenOf(tool?._meta?.ui?.resourceUri), `${prompt.id}: widget`).toBe(prompt.widget);
      expect(tool?.annotations?.readOnlyHint === true, `${prompt.id}: readOnly`).toBe(prompt.readOnly);
    }
  });

  it("asks the manager, not staff, for every tool only an admin may use", () => {
    const adminOnly = ["add_policy_document", "approve_report", "bulk_import_orders", "invite_member", "list_company_members", "remove_member", "update_company_playbook", "update_company_settings", "upgrade_plan"];
    for (const prompt of [...prompts, ...planPrompts]) if (adminOnly.includes(prompt.tool)) expect(prompt.asker, prompt.id).toBe("manager");
  });
});
